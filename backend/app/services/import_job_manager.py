import json
import uuid
import logging
import time
from redis.asyncio import Redis
from redis.exceptions import RedisError
from app.core.config import get_settings
from app.services.import_utils import IS_TESTING

logger = logging.getLogger("import_job_manager")

class ImportJobManager:
    _local_jobs = {}  # Fallback in-memory job status store for testing/Redis outages
    _local_queue = []  # Fallback in-memory queue
    _redis_backoff_until = 0.0
    _redis_unavailable_logged = False
    _REDIS_COOLDOWN_SECONDS = 30.0

    @classmethod
    def _should_try_redis(cls) -> bool:
        return not IS_TESTING and time.monotonic() >= cls._redis_backoff_until

    @classmethod
    def _mark_redis_failure(cls, action: str, err: Exception) -> None:
        cls._redis_backoff_until = time.monotonic() + cls._REDIS_COOLDOWN_SECONDS
        if not cls._redis_unavailable_logged:
            logger.warning(
                "Redis %s failure: %s. Using local fallback (retrying in %ds).",
                action,
                err,
                int(cls._REDIS_COOLDOWN_SECONDS),
            )
            cls._redis_unavailable_logged = True

    @classmethod
    def _mark_redis_success(cls) -> None:
        cls._redis_backoff_until = 0.0
        cls._redis_unavailable_logged = False

    @classmethod
    def _get_redis(cls, socket_timeout: float = 0.5) -> Redis:
        settings = get_settings()
        return Redis.from_url(
            settings.REDIS_URL,
            decode_responses=True,
            socket_connect_timeout=0.5,
            socket_timeout=socket_timeout,
        )


    @classmethod
    async def enqueue_import(cls, url_or_slug: str, user_id: str = None) -> str:
        """
        Enqueues a new import request and returns a unique job ID.
        """
        job_id = str(uuid.uuid4())
        job_data = {
            "id": job_id,
            "url_or_slug": url_or_slug,
            "user_id": user_id,
            "status": "pending",
            "progress": 0,
            "result": None,
            "error": None
        }

        # Store initial state and queue the task
        if cls._should_try_redis():
            try:
                redis = cls._get_redis()
                try:
                    from app.services.import_utils import normalize_title_aggressive
                    norm_q = normalize_title_aggressive(url_or_slug)
                    if norm_q:
                        try:
                            await redis.zincrby("metrics:top_queries", 1, norm_q)
                        except Exception as e:
                            logger.warning(f"Failed to record top query metric: {e}")

                    await redis.set(f"import_job:{job_id}", json.dumps(job_data), ex=86400)
                    payload = json.dumps({
                        "job_id": job_id,
                        "url_or_slug": url_or_slug,
                        "user_id": user_id
                    })
                    await redis.lpush("import_queue", payload)
                    cls._mark_redis_success()
                    logger.info(f"Enqueued job {job_id} to Redis import_queue")
                    return job_id
                finally:
                    await redis.aclose()
            except (RedisError, Exception) as err:
                cls._mark_redis_failure("queue", err)

        # In-memory fallback
        cls._local_jobs[job_id] = job_data
        cls._local_queue.append({
            "job_id": job_id,
            "url_or_slug": url_or_slug,
            "user_id": user_id
        })
        logger.info(f"Enqueued job {job_id} to local in-memory queue")
        return job_id

    @classmethod
    async def dequeue_import(cls, timeout: int = 5) -> dict | None:
        """
        Dequeues an import job from the queue (blocking with timeout).
        Returns a dict: {"job_id": job_id, "url_or_slug": url_or_slug, "user_id": user_id} or None.
        """
        if cls._should_try_redis():
            try:
                redis = cls._get_redis(socket_timeout=timeout + 5.0)
                try:
                    result = await redis.brpop("import_queue", timeout=timeout)
                    cls._mark_redis_success()
                    if result:
                        _, payload_str = result
                        return json.loads(payload_str)
                finally:
                    await redis.aclose()
            except (RedisError, Exception) as err:
                cls._mark_redis_failure("dequeue", err)

        # Local in-memory queue fallback
        if cls._local_queue:
            return cls._local_queue.pop(0)
        return None

    @classmethod
    async def get_job_status(cls, job_id: str) -> dict | None:
        """
        Retrieves the status of an import job.
        """
        if cls._should_try_redis():
            try:
                redis = cls._get_redis()
                try:
                    data = await redis.get(f"import_job:{job_id}")
                    cls._mark_redis_success()
                    if data:
                        return json.loads(data)
                finally:
                    await redis.aclose()
            except (RedisError, Exception) as err:
                cls._mark_redis_failure(f"get_status({job_id})", err)

        return cls._local_jobs.get(job_id)

    @classmethod
    async def update_progress(cls, job_id: str, progress: int):
        """
        Updates the progress percentage of an in-progress job.
        """
        job_data = await cls.get_job_status(job_id)
        if not job_data:
            return

        job_data["progress"] = progress
        job_data["status"] = "processing"

        if cls._should_try_redis():
            try:
                redis = cls._get_redis()
                try:
                    await redis.set(f"import_job:{job_id}", json.dumps(job_data), ex=86400)
                    cls._mark_redis_success()
                    return
                finally:
                    await redis.aclose()
            except (RedisError, Exception) as err:
                cls._mark_redis_failure(f"update_progress({job_id})", err)

        cls._local_jobs[job_id] = job_data

    @classmethod
    async def complete_job(cls, job_id: str, result_slug: str, details: dict = None):
        """
        Marks a job as completed with its outcome.
        """
        job_data = await cls.get_job_status(job_id)
        if not job_data:
            return

        job_data["progress"] = 100
        job_data["status"] = "completed"
        job_data["result"] = {"slug": result_slug, "details": details}

        if cls._should_try_redis():
            try:
                redis = cls._get_redis()
                try:
                    await redis.set(f"import_job:{job_id}", json.dumps(job_data), ex=86400)
                    cls._mark_redis_success()
                    return
                finally:
                    await redis.aclose()
            except (RedisError, Exception) as err:
                cls._mark_redis_failure(f"complete_job({job_id})", err)

        cls._local_jobs[job_id] = job_data

    @classmethod
    async def fail_job(cls, job_id: str, error_msg: str):
        """
        Marks a job as failed with an error message.
        """
        job_data = await cls.get_job_status(job_id)
        if not job_data:
            return

        job_data["progress"] = 100
        job_data["status"] = "failed"
        job_data["error"] = error_msg

        if cls._should_try_redis():
            try:
                redis = cls._get_redis()
                try:
                    await redis.set(f"import_job:{job_id}", json.dumps(job_data), ex=86400)
                    cls._mark_redis_success()
                    return
                finally:
                    await redis.aclose()
            except (RedisError, Exception) as err:
                cls._mark_redis_failure(f"fail_job({job_id})", err)

        cls._local_jobs[job_id] = job_data
