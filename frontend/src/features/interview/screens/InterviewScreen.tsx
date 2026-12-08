import React, { useState, useRef, useEffect } from 'react';
import { useInterview } from '../InterviewContext';
import { useInterviewAI } from '../useInterviewAI';
import { QuestionCard } from '../components/QuestionCard';
import { AnswerInput } from '../components/AnswerInput';
import { ConfidenceMeter } from '../components/ConfidenceMeter';
import { InterviewTimer } from '../components/InterviewTimer';
import { ChevronRight, CornerDownRight, ShieldCheck, Star } from 'lucide-react';
import type { InterviewAnswer, AnswerEvaluation, InterviewQuestion, InterviewReport } from '../types';
import { useToast } from '../../../shared/ui/toast/ToastProvider';

interface InterviewScreenProps {
  onComplete: (report: InterviewReport) => void;
}

export const InterviewScreen: React.FC<InterviewScreenProps> = ({ onComplete }) => {
  const {
    session,
    currentQuestionIndex,
    isAiThinking,
    submitAnswer,
    addEvaluation,
    addFollowUpQuestion,
    setIsAiThinking,
    completeInterview
  } = useInterview();

  const { evaluateAnswer, generateFollowUp, generateReport } = useInterviewAI();
  const { error: showToastError } = useToast();

  const [activeTab, setActiveTab] = useState<'current' | 'history'>('current');
  const [currentAnswer, setCurrentAnswer] = useState<InterviewAnswer | null>(null);
  const [pendingEvaluation, setPendingEvaluation] = useState<{
    question: InterviewQuestion;
    answer: InterviewAnswer;
  } | null>(null);
  const [evaluationError, setEvaluationError] = useState<string | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<AnswerEvaluation | null>(null);
  const [durationSec, setDurationSec] = useState(0);
  const [confidence, setConfidence] = useState<number | null>(null);

  // Keep a ref to always have the latest session — avoids stale closure
  // when handleNextQuestion fires after async evaluations update state.
  // Hooks must remain unconditional before the early return below.
  const sessionRef = useRef(session);
  useEffect(() => {
    sessionRef.current = session;
  });

  if (!session) return null;

  const currentQuestion: InterviewQuestion | undefined = session.questions[currentQuestionIndex];
  const totalQuestions = session.questions.length;

  const handleTick = (secs: number) => {
    setDurationSec(secs);
  };

  const runAnswerEvaluation = async (
    question: InterviewQuestion,
    answer: InterviewAnswer
  ) => {
    setIsAiThinking(true);
    setEvaluationError(null);
    setPendingEvaluation({ question, answer });

    try {
      const liveSession = sessionRef.current ?? session;
      const ev = await evaluateAnswer(question, answer, liveSession);
      submitAnswer(answer);
      setCurrentAnswer(answer);
      setEvaluation(ev);
      setConfidence(Math.round(ev.scores.confidence * 10));
      addEvaluation(ev);
      setPendingEvaluation(null);

      if (
        (liveSession.config.difficulty === 'hard' || liveSession.config.difficulty === 'expert') &&
        ev.nextDifficulty !== 'same' &&
        liveSession.questions.length < liveSession.config.questionCount + 2
      ) {
        const followUp = await generateFollowUp(question, ev, liveSession.submissionContext);
        addFollowUpQuestion(followUp);
      }
    } catch (err: unknown) {
      console.error(err);
      const errMsg = err instanceof Error ? err.message : 'Failed to evaluate answer with AI.';
      setEvaluationError(errMsg);
      showToastError(errMsg);
    } finally {
      setIsAiThinking(false);
    }
  };

  const handleAnswerSubmit = async (text: string, method: 'typed' | 'voice') => {
    if (!currentQuestion) return;

    const newAnswer: InterviewAnswer = {
      questionId: currentQuestion.id,
      text,
      method,
      durationSec,
      submittedAt: Date.now()
    };

    await runAnswerEvaluation(currentQuestion, newAnswer);
  };

  const requestFinalReport = async () => {
    const liveSession = sessionRef.current ?? session;
    setIsAiThinking(true);
    setReportError(null);
    try {
      const report = await generateReport(liveSession);
      completeInterview(report);
      onComplete(report);
    } catch (err: unknown) {
      console.error(err);
      const errMsg = err instanceof Error ? err.message : 'Failed to generate final AI interview report.';
      setReportError(errMsg);
      showToastError(errMsg);
    } finally {
      setIsAiThinking(false);
    }
  };

  const handleNextQuestion = async () => {
    setEvaluation(null);
    setCurrentAnswer(null);
    setDurationSec(0);

    const liveSession = sessionRef.current ?? session;
    const liveTotalQuestions = liveSession.questions.length;

    if (currentQuestionIndex >= liveTotalQuestions) {
      await requestFinalReport();
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 max-w-5xl mx-auto py-4">
      {/* Left Columns (Active Q&A) */}
      <div className="lg:col-span-2 space-y-4">
        {/* Navigation & Progress Bar */}
        <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
          <div className="flex items-center gap-2 select-none">
            <span className="w-2 h-2 rounded-full bg-indigo-500 animate-pulse" />
            <span className="text-xs font-black text-white/45 uppercase tracking-wider">
              Live Mock Interview loop
            </span>
          </div>
          <div className="flex items-center gap-3">
            <InterviewTimer isActive={!isAiThinking && !evaluation} onTick={handleTick} />
          </div>
        </div>

        {/* Live Active Q&A */}
        {reportError ? (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-6 space-y-4">
            <h3 className="text-sm font-bold text-rose-300">Report Generation Failed</h3>
            <p className="text-xs text-white/70">{reportError}</p>
            <button
              type="button"
              onClick={() => void requestFinalReport()}
              disabled={isAiThinking}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer"
            >
              {isAiThinking ? 'Generating Report...' : 'Retry Report Generation'}
            </button>
          </div>
        ) : evaluation ? (
          /* Evaluation display card */
          <div className="rounded-2xl border border-[#262835] bg-gradient-to-br from-[#1c1d27] via-[#12131a] to-[#0d0e14] p-5 sm:p-6 space-y-4 shadow-2xl select-none relative overflow-hidden hover:border-[#343647] transition-all duration-300">
            <div className="absolute inset-0 bg-gradient-to-b from-emerald-500/[0.02] to-transparent pointer-events-none" />

            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-black text-emerald-400 uppercase tracking-wider">
                <ShieldCheck className="w-4 h-4" />
                Turn Completed
              </span>
              <div className="font-mono text-sm font-black text-emerald-400">
                Score: {evaluation.score}/10
              </div>
            </div>

            <div className="space-y-1 mt-2">
              <span className="text-[10px] font-bold text-white/30 uppercase tracking-widest block">
                Your Answer
              </span>
              <p className="text-[11px] text-white/60 italic bg-[#08090d]/85 p-2.5 rounded-lg border border-white/[0.04] select-text shadow-inner">
                "{currentAnswer?.text}"
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
              <div className="space-y-1">
                <span className="text-[10px] font-bold text-white/30 uppercase tracking-widest block">
                  Interviewer Feedback
                </span>
                <p className="text-[11px] text-white/80 leading-relaxed select-text bg-[#08090d]/85 p-2.5 rounded-lg border border-white/[0.04] shadow-inner">
                  {evaluation.feedback}
                </p>
              </div>

              <div className="space-y-1">
                <span className="text-[10px] font-bold text-white/30 uppercase tracking-widest block">
                  Expected Discussion Points
                </span>
                <p className="text-[11px] text-white/80 leading-relaxed select-text bg-[#08090d]/85 p-2.5 rounded-lg border border-white/[0.04] shadow-inner">
                  {evaluation.expectedDiscussion}
                </p>
              </div>
            </div>

            <button
              onClick={handleNextQuestion}
              className="w-full mt-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider bg-[#0d0f14]/80 border border-white/[0.06] hover:bg-[#131316]/80 text-white/80 transition-all select-none flex items-center justify-center gap-1 cursor-pointer"
            >
              {currentQuestionIndex + 1 >= totalQuestions ? 'Finish & Generate Report' : 'Next Question'}
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          /* Asking Question & input */
          currentQuestion && (
            <div className="space-y-4">
              <QuestionCard
                question={currentQuestion}
                currentIndex={currentQuestionIndex}
                totalQuestions={totalQuestions}
                isAiThinking={isAiThinking}
              />
              {evaluationError && pendingEvaluation && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-rose-300">AI Evaluation Error</p>
                    <p className="text-[11px] text-white/70">{evaluationError}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void runAnswerEvaluation(pendingEvaluation.question, pendingEvaluation.answer)}
                    disabled={isAiThinking}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white shrink-0 cursor-pointer"
                  >
                    Retry Evaluation
                  </button>
                </div>
              )}
              <AnswerInput onSubmit={handleAnswerSubmit} disabled={isAiThinking} />
            </div>
          )
        )}
      </div>

      {/* Right Column (Live stats, waveforms & Q&A archive) */}
      <div className="space-y-4">
        {/* Toggle between Confidence stats and Q&A feed on small layout */}
        <div className="flex sm:hidden border border-white/[0.06] rounded-lg p-0.5 bg-white/[0.01]">
          <button
            onClick={() => setActiveTab('current')}
            className={`flex-1 py-1.5 text-center text-[10px] font-bold uppercase tracking-wider rounded transition-all ${
              activeTab === 'current' ? 'bg-white/[0.06] text-white/95' : 'text-white/40'
            }`}
          >
            Metrics
          </button>
          <button
            onClick={() => setActiveTab('history')}
            className={`flex-1 py-1.5 text-center text-[10px] font-bold uppercase tracking-wider rounded transition-all ${
              activeTab === 'history' ? 'bg-white/[0.06] text-white/95' : 'text-white/40'
            }`}
          >
            History ({session.answers.length})
          </button>
        </div>

        {/* Confidence Widget */}
        <div className={activeTab === 'current' ? 'block' : 'hidden sm:block'}>
          <ConfidenceMeter value={confidence} isVoiceActive={isAiThinking} />
        </div>

        {/* Live Conversation Transcript Feed */}
        <div className={`rounded-xl border border-white/[0.06] bg-[#0d0f14]/40 p-4.5 space-y-3.5 select-none ${
          activeTab === 'history' ? 'block' : 'hidden sm:block'
        }`}>
          <div className="flex items-center justify-between pb-2 border-b border-white/[0.06]">
            <span className="text-[9px] font-bold uppercase tracking-widest text-white/30">
              Mock Conversation history
            </span>
            <span className="px-1.5 py-0.5 rounded bg-white/[0.02] text-[9px] font-mono font-bold text-white/40">
              {session.answers.length} turns
            </span>
          </div>

          <div className="space-y-3 max-h-[280px] overflow-y-auto">
            {session.answers.length === 0 ? (
              <p className="text-[10px] text-white/30 text-center py-6">
                Waiting for the first answer submission...
              </p>
            ) : (
              session.questions.slice(0, session.answers.length).map((q, idx) => {
                const ans = session.answers[idx];
                const ev = session.evaluations[idx];

                return (
                  <div key={q.id} className="space-y-1.5 border-b border-white/[0.04] pb-2.5 last:border-0 last:pb-0">
                    <div className="flex items-start gap-1">
                      <Star className="w-3 h-3 text-indigo-400 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <span className="text-[10px] text-white/40 font-bold block">
                          Q{idx + 1}: {q.text.slice(0, 50)}...
                        </span>
                        <div className="flex items-start gap-1 text-[10px] text-white/50 mt-1 pl-2 border-l border-white/[0.06]">
                          <CornerDownRight className="w-2.5 h-2.5 text-white/30 mt-0.5 shrink-0" />
                          <span className="truncate italic">"{ans?.text}"</span>
                        </div>
                        {ev && (
                          <div className="flex items-center gap-1.5 mt-1.5 pl-2">
                            <span className="px-1 py-0.2 bg-emerald-500/10 border border-emerald-500/20 text-[8px] font-bold text-emerald-400 rounded">
                              Score: {ev.score}/10
                            </span>
                            <span className="text-[9px] text-white/40 truncate max-w-[120px]">
                              {ev.feedback}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
