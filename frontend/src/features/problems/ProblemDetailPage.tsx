import React, { lazy, Suspense, useState, useEffect, useRef, useCallback } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle, Terminal, Lightbulb, Clock, ChevronRight, ChevronLeft, Lock, BookOpen, Layout, Sparkles } from 'lucide-react';
import { api } from '../../shared/lib/api';
import { BugXLogo } from '../../shared/ui/logo/BugXLogo';
import { userStorage } from '../../shared/lib/userState';
import type { SubmissionResponse, SubmissionResultResponse } from '../../shared/lib/api';
import { safeParseDate } from '../../shared/lib/date';
import { MOCK_PROBLEM_DETAILS } from '../../shared/lib/mockData';
import { Button } from '../../shared/ui/button/Button';
import { useAuth } from '../auth/useAuth';
import { useToast } from '../../shared/ui/toast/ToastProvider';
import { SplitPane } from './components/SplitPane';
import { TestCasePanel } from './components/TestCasePanel';
import { ProblemDescription } from './components/ProblemDescription';
import { cn } from '../../shared/lib/cn';
import { XProvider, useX } from '../x/XContext';
import { XPanel } from '../x/XPanel';
import { AiCoachProvider, useAiCoach } from '../coach/AiCoachContext';
import { AiCoachPanel } from '../coach/AiCoachPanel';

const CodeEditor = lazy(() => import('./components/CodeEditor').then(module => ({ default: module.CodeEditor })));

// Inner component that consumes XContext
const ProblemDetailInner: React.FC = () => {
  const { isOpen: isXOpen, togglePanel: toggleX, closePanel: closeX } = useX();
  const { isCoachOpen, closeCoach } = useAiCoach();
  const { slug } = useParams<{ slug: string }>();

  // Ensure AI panel is closed by default when opening any problem (showing Question & Code panels)
  useEffect(() => {
    closeX();
    closeCoach();
  }, [slug, closeX, closeCoach]);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { error: showToastError, success: showToastSuccess, registerBackgroundSubmission, setActivePageSubmissionId, markSubmissionHandled } = useToast();

  // Fetch Problem details
  const { data: problem, isLoading, isError, error } = useQuery({
    queryKey: ['problems', 'detail', slug],
    queryFn: async () => {
      try {
        return await api.problems.get(slug || '');
      } catch {
        // Offline fallback
        const mock = MOCK_PROBLEM_DETAILS[slug || ''];
        if (mock) return mock;
        throw new Error('Problem not found');
      }
    },
    enabled: !!slug,
    retry: 0,
  });

const [isRunning, setIsRunning] = useState(false);
   const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPolling, setIsPolling] = useState(false);
  const [activeSubmission, setActiveSubmission] = useState<SubmissionResponse | null>(null);
  const [results, setResults] = useState<SubmissionResultResponse[] | null>(null);
  const [testPanelHeight, setTestPanelHeight] = useState(340);
  const [prevHeight, setPrevHeight] = useState(340);

  const handleCollapse = () => {
    let nextHeight: number;
    if (testPanelHeight > 40) {
      setPrevHeight(testPanelHeight);
      nextHeight = 40;
    } else {
      nextHeight = prevHeight > 40 ? prevHeight : 340;
    }
    setTestPanelHeight(nextHeight);
    currentHeightRef.current = nextHeight;
  };

  const handleMaximize = () => {
    const parent = testPanelRef.current?.parentElement;
    const containerHeight = parent ? parent.offsetHeight : 600;
    const editorMinHeight = 120;
    const handleHeight = 12;
    const maxTestHeight = Math.max(200, containerHeight - editorMinHeight - handleHeight);

    let nextHeight: number;
    if (testPanelHeight >= maxTestHeight - 10) {
      nextHeight = prevHeight < maxTestHeight - 10 && prevHeight > 40 ? prevHeight : 340;
    } else {
      setPrevHeight(testPanelHeight);
      nextHeight = maxTestHeight;
    }
    setTestPanelHeight(nextHeight);
    currentHeightRef.current = nextHeight;
  };

  const [isResizing, setIsResizing] = useState(false);
  const startYRef = useRef<number>(0);
  const startHeightRef = useRef<number>(0);
  const hasDraggedRef = useRef<boolean>(false);

  // Lifted Editor States & Tab States
  const [isDescOpen, setIsDescOpenState] = useState<boolean>(() => {
    const saved = localStorage.getItem('bugx_desc_open');
    return saved !== 'false';
  });
  const setIsDescOpen = useCallback((val: boolean | ((prev: boolean) => boolean)) => {
    setIsDescOpenState(prev => {
      const next = typeof val === 'function' ? val(prev) : val;
      localStorage.setItem('bugx_desc_open', String(next));
      return next;
    });
  }, []);
  const [activeTab, setActiveTabState] = useState<'description' | 'submissions'>(() => {
    return (localStorage.getItem('bugx_active_tab') as 'description' | 'submissions') || 'description';
  });
  const setActiveTab = useCallback((tab: 'description' | 'submissions') => {
    setActiveTabState(tab);
    localStorage.setItem('bugx_active_tab', tab);
  }, []);
  const [showComingSoon, setShowComingSoon] = useState(false);
  const [comingSoonFeature, setComingSoonFeature] = useState('');
  const [expandedSubmissionId, setExpandedSubmissionId] = useState<string | null>(null);
  const [language, setLanguage] = useState<'python' | 'javascript' | 'cpp' | 'java'>('cpp');
  const [code, setCode] = useState('');

  // Notes state
  const [notes, setNotes] = useState('');
  const [isNotesExpanded, setIsNotesExpanded] = useState(false);


  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
  e.preventDefault();
  e.currentTarget.setPointerCapture(e.pointerId);

  setIsResizing(true);
  startYRef.current = e.clientY;

  const currentHeight = testPanelRef.current ? testPanelRef.current.offsetHeight : testPanelHeight;
  startHeightRef.current = currentHeight;
  currentHeightRef.current = currentHeight;
  hasDraggedRef.current = false;

  document.body.style.cursor = 'ns-resize';
  document.body.style.userSelect = 'none';
  document.body.style.webkitUserSelect = 'none';

  const handleDragMove = (moveEvent: PointerEvent) => {
    const deltaY = moveEvent.clientY - startYRef.current;

    if (Math.abs(deltaY) > 2) {
      hasDraggedRef.current = true;
    }

    const newHeight = startHeightRef.current - deltaY;
    const parent = testPanelRef.current?.parentElement;
    const containerHeight = parent ? parent.offsetHeight : window.innerHeight - 200;

    const editorMinHeight = 120;
    const handleHeight = 12;
    const minTestHeight = 0;
    const maxTestHeight = Math.max(minTestHeight, containerHeight - editorMinHeight - handleHeight);

    const clampedHeight = Math.max(minTestHeight, Math.min(newHeight, maxTestHeight));

    currentHeightRef.current = clampedHeight;

    if (animationFrameIdRef.current) {
      cancelAnimationFrame(animationFrameIdRef.current);
    }

    animationFrameIdRef.current = requestAnimationFrame(() => {
      setTestPanelHeight(clampedHeight);
    });
  };

  const handleDragEnd = () => {
    setIsResizing(false);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    document.body.style.webkitUserSelect = '';

    if (animationFrameIdRef.current) {
      cancelAnimationFrame(animationFrameIdRef.current);
      animationFrameIdRef.current = null;
    }

    setTestPanelHeight(currentHeightRef.current);

    window.removeEventListener('pointermove', handleDragMove);
    window.removeEventListener('pointerup', handleDragEnd);
    window.removeEventListener('pointercancel', handleDragEnd);
  };

  window.addEventListener('pointermove', handleDragMove);
  window.addEventListener('pointerup', handleDragEnd);
  window.addEventListener('pointercancel', handleDragEnd);
};
  const [isLoadingLastSub, setIsLoadingLastSub] = useState(false);
  const [lastSubmissionData, setLastSubmissionData] = useState<{ source_code: string; language: string } | null>(null);

  // Helper functions for starter and saved code
  const getStarterCode = (lang: 'python' | 'javascript' | 'cpp' | 'java', templatesList?: { language: string; source_code?: string; template_code?: string }[]) => {
    const list = templatesList || problem?.templates;
    if (!list) return '';
    const found = list.find((t) => t.language === lang);
    const defaultCode = lang === 'python'
      ? '# Write your python code here\n'
      : lang === 'javascript'
      ? '// Write your javascript code here\n'
      : lang === 'cpp'
      ? '// Write your C++ code here\n'
      : '// Write your Java code here\n';
    if (found) return found.source_code || found.template_code || defaultCode;
    return defaultCode;
  };

  const getSavedCode = (lang: 'python' | 'javascript' | 'cpp' | 'java', slugStr = slug, templatesList?: { language: string; source_code?: string; template_code?: string }[]) => {
    if (!slugStr) return '';
    if (!user) return getStarterCode(lang, templatesList || problem?.templates);
    const savedDraft = userStorage.getDraft(user.id, slugStr, lang);
    return savedDraft !== null ? savedDraft : getStarterCode(lang, templatesList || problem?.templates);
  };

  // Load language preference from userState when user changes
  useEffect(() => {
    if (!user) return;
    const savedLang = userStorage.getLanguage(user.id);
    if (savedLang && ['python', 'javascript', 'cpp', 'java'].includes(savedLang)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLanguage(savedLang as 'python' | 'javascript' | 'cpp' | 'java');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Sync draft code when problem details load, language changes, or user changes
  useEffect(() => {
    if (problem) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCode(getSavedCode(language, problem.slug, problem.templates));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem?.slug, language, user?.id]);

  // Load notes from userState when problem changes or user changes
  useEffect(() => {
    if (problem && user) {
      const savedNotes = userStorage.getNote(user.id, problem.slug);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setNotes(savedNotes || '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem?.slug, user?.id]);

  useEffect(() => {
    const handleApply = (e: Event) => {
      const ce = e as CustomEvent<{ code: string; mode: 'replace' | 'insert' }>;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const editor = (window as any).bugxActiveEditor;
      if (!editor) {
        return;
      }
      if (ce.detail.mode === 'replace') {
        setCode(ce.detail.code);
        if (problem && user) {
          userStorage.setDraft(user.id, problem.slug, language, ce.detail.code);
        }
      } else {
        setCode(prev => {
          const next = prev + '\n' + ce.detail.code;
          if (problem && user) {
            userStorage.setDraft(user.id, problem.slug, language, next);
          }
          return next;
        });
      }
      showToastSuccess("Applied code to editor.");
    };
    window.addEventListener('x-apply-code-to-editor', handleApply);
    return () => window.removeEventListener('x-apply-code-to-editor', handleApply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, problem, user]);

  // When lastSubmission prop changes (loaded from API), apply it
  useEffect(() => {
    if (lastSubmissionData && user) {
      const lang = lastSubmissionData.language as 'python' | 'javascript' | 'cpp' | 'java';
      if (['python', 'javascript', 'cpp', 'java'].includes(lang)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setLanguage(lang);
        userStorage.setLanguage(user.id, lang);
      }
      setCode(lastSubmissionData.source_code);
      if (problem) {
        userStorage.setDraft(user.id, problem.slug, lang, lastSubmissionData.source_code);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastSubmissionData, problem, user?.id]);

  const handleLanguageChange = (newLang: 'python' | 'javascript' | 'cpp' | 'java') => {
    setLanguage(newLang);
    if (user) {
      userStorage.setLanguage(user.id, newLang);
    }
    if (problem) {
      setCode(getSavedCode(newLang, problem.slug, problem.templates));
    }
  };

  const handleCodeChange = (newCode: string) => {
    setCode(newCode);
    if (problem && user) {
      userStorage.setDraft(user.id, problem.slug, language, newCode);
    }
  };

  const handleReset = () => {
    if (window.confirm('Reset code to template? Your unsaved draft will be lost.')) {
      if (problem && user) {
        userStorage.removeDraft(user.id, problem.slug, language);
        setCode(getStarterCode(language, problem.templates));
      }
    }
  };

  // Fetch user submissions for this problem
  const { data: userSubmissions, isLoading: isLoadingSubmissions, refetch: refetchSubmissions } = useQuery({
    queryKey: ['problems', 'detail', slug, 'user-submissions'],
    queryFn: async () => {
      if (!user || !problem) return null;
      return await api.users.getSubmissions(1, 50, problem.id);
    },
    enabled: !!slug && !!user && !!problem,
  });

  // Submission rate limiting cooldown
  const [submissionCooldown, setSubmissionCooldown] = useState(0);

  // Resize refs
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const testPanelRef = useRef<HTMLDivElement | null>(null);
  const currentHeightRef = useRef<number>(340);
  const animationFrameIdRef = useRef<number | null>(null);

  // Decrement submission cooldown
  useEffect(() => {
    if (submissionCooldown > 0) {
      const timer = setTimeout(() => {
        setSubmissionCooldown(prev => prev - 1);
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [submissionCooldown]);



  // Persisted settings (reactive to global settings modal changes)
  const [autoReset, setAutoReset] = useState(() => localStorage.getItem('bugx_autoReset') === 'true');
  const [focusMode, setFocusMode] = useState(() => localStorage.getItem('bugx_focusMode') === 'true');
  // Cinematic transition states
  const [enterOverlay, setEnterOverlay] = useState(false);
  const [exitOverlay, setExitOverlay] = useState(false);

  useEffect(() => {
    const handleSyncSettings = () => {
      setAutoReset(localStorage.getItem('bugx_autoReset') === 'true');
      const newFocusMode = localStorage.getItem('bugx_focusMode') === 'true';

      if (newFocusMode && !focusMode) {
        // Enter: Show overlay immediately, swap layout underneath, dissolve overlay slowly
        setEnterOverlay(true);
        setFocusMode(true);
        setTimeout(() => {
          setEnterOverlay(false);
        }, 1500);
      } else if (!newFocusMode && focusMode) {
        // Exit: Show exit overlay, wait for opacity peak, swap layout, dissolve overlay
        setExitOverlay(true);
        setTimeout(() => {
          setFocusMode(false);
        }, 450);
        setTimeout(() => {
          setExitOverlay(false);
        }, 1200);
      }
    };
    window.addEventListener('bugx-settings-changed', handleSyncSettings);
    return () => window.removeEventListener('bugx-settings-changed', handleSyncSettings);
  }, [focusMode]);

  // Fetch problems list for Prev/Next navigation in Focus Mode
  const currentTag = problem?.tags?.[0]?.name;
  const { data: navigationListResponse } = useQuery({
    queryKey: ['problems', 'navigation-list', currentTag],
    queryFn: () => api.problems.list({ page: 1, limit: 100, tag: currentTag }),
    enabled: !!problem,
  });

  const problemsList = navigationListResponse?.items || [];
  const currentIdx = problemsList.findIndex(p => p.slug === slug);
  const prevProblem = currentIdx > 0 ? problemsList[currentIdx - 1] : null;
  const nextProblem = currentIdx >= 0 && currentIdx < problemsList.length - 1 ? problemsList[currentIdx + 1] : null;


  // Responsive state
  const [isLargeScreen, setIsLargeScreen] = useState(window.innerWidth >= 1024);
  const [mobileTab, setMobileTabState] = useState<'description' | 'submissions' | 'editor' | 'x' | 'coach'>(() => {
    const saved = localStorage.getItem('bugx_mobile_tab');
    if (saved === 'description' || saved === 'submissions' || saved === 'editor' || saved === 'x' || saved === 'coach') {
      return saved;
    }
    return 'description';
  });
  const setMobileTab = useCallback((tab: 'description' | 'submissions' | 'editor' | 'x' | 'coach') => {
    setMobileTabState(tab);
    localStorage.setItem('bugx_mobile_tab', tab);
  }, []);

  const handleToggleNotes = () => {
    if (isLargeScreen) {
      setActiveTab('description');
    } else {
      setMobileTab('description');
    }
    setIsNotesExpanded(prev => !prev);
    if (!isNotesExpanded) {
      setTimeout(() => {
        const element = document.getElementById('notes-textarea');
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
          (element as HTMLTextAreaElement).focus();
        }
      }, 100);
    }
  };

  const handleShowHints = () => {
    setActiveTab('description');
    setMobileTab('description');
    setTimeout(() => {
      const element = document.getElementById('problem-hints-section');
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        // Flash background to get user's attention
        element.style.transition = 'background-color 0.3s ease';
        const originalBg = element.style.backgroundColor;
        element.style.backgroundColor = 'rgba(234, 179, 8, 0.15)'; // soft amber highlight
        setTimeout(() => {
          element.style.backgroundColor = originalBg;
        }, 1000);
      }
    }, 100);
  };

  const pollingCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const handleResize = () => {
      setIsLargeScreen(window.innerWidth >= 1024);
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      if (pollingCleanupRef.current) {
        pollingCleanupRef.current();
      }
      setActivePageSubmissionId(null);
    };
  }, [setActivePageSubmissionId]);

  // problem query moved to top of component to avoid initialization order error

  // Fetch last submission to populate the editor automatically if no local draft exists
  const { data: fetchedLastSubmission } = useQuery({
    queryKey: ['problems', 'detail', slug, 'last-submission-fetch'],
    queryFn: async () => {
      if (!user || !slug) return null;
      try {
        return await api.problems.getLastSubmission(slug);
      } catch (err: unknown) {
        const errorObj = err as { status?: number };
        if (errorObj?.status === 404) {
          return null;
        }
        throw err;
      }
    },
    enabled: !!slug && !!user && !!problem,
    retry: (failureCount, error: unknown) => {
      const errorObj = error as { status?: number };
      if (errorObj?.status === 404) return false;
      return failureCount < 3;
    },
  });

  // If no local draft exists in localStorage, automatically load the last submission from database
  useEffect(() => {
    if (problem && user && fetchedLastSubmission) {
      const lang = fetchedLastSubmission.language as 'python' | 'javascript' | 'cpp' | 'java';
      
      // Load last submission only if they do not already have a local draft saved in localStorage for this language
      if (userStorage.getDraft(user.id, problem.slug, lang) === null) {
        if (['python', 'javascript', 'cpp', 'java'].includes(lang)) {
          // eslint-disable-next-line react-hooks/set-state-in-effect
          setLanguage(lang);
          userStorage.setLanguage(user.id, lang);
        }
        setCode(fetchedLastSubmission.source_code);
        userStorage.setDraft(user.id, problem.slug, lang, fetchedLastSubmission.source_code);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchedLastSubmission, problem, user?.id]);

  // Polling loop
  const pollSubmission = (
    id: string,
    isRunOnly: boolean,
    onTerminal: (sub: SubmissionResponse) => void,
    onScoreUpdated?: () => void
  ) => {
    let timeoutId: ReturnType<typeof setTimeout>;
    let scorePollingCount = 0;

    const check = async () => {
      try {
        const sub = await api.submissions.get(id);

        if (sub.status === 'PENDING' || sub.status === 'RUNNING') {
          setActiveSubmission(sub);
          timeoutId = setTimeout(check, 1500);
        } else {
          // Status is terminal
          if (!isRunOnly && sub.status === 'ACCEPTED' && sub.score === 0) {
            scorePollingCount++;
            if (scorePollingCount < 30) {
              onTerminal(sub); // Let user see progress
              timeoutId = setTimeout(check, 2000);
              return;
            }
          }

          onTerminal(sub);
          if (onScoreUpdated && sub.status === 'ACCEPTED') {
            onScoreUpdated();
          }
        }
      } catch (err) {
        console.error("Polling error:", err);
        timeoutId = setTimeout(check, 2000);
      }
    };

    timeoutId = setTimeout(check, 1000);
    return () => clearTimeout(timeoutId);
  };

  const handleLoadLastSubmission = async () => {
    if (!user || !slug) return;
    setIsLoadingLastSub(true);
    try {
      const lastSub = await api.problems.getLastSubmission(slug);
      setLastSubmissionData({ source_code: lastSub.source_code, language: lastSub.language });
      showToastSuccess('Last submission loaded into editor.');
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string };
      if (errorObj?.status === 404) {
        showToastError('No previous submissions found for this problem.');
      } else {
        showToastError(errorObj?.message || 'Failed to load last submission.');
      }
    } finally {
      setIsLoadingLastSub(false);
    }
  };

  const handleRun = async (code: string, language: string) => {
    if (!user) {
      showToastError("Please log in to run your code.");
      return;
    }
    if (!problem) return;

    setIsRunning(true);
    setIsPolling(true);
    setResults(null);
    setActiveSubmission(null);

    // Switch tab on mobile to display results
    if (!isLargeScreen) {
      setMobileTab('editor');
    }

    try {
      const response = await api.submissions.create({
        problem_id: problem.id,
        language,
        source_code: code,
        run_samples_only: true,
      });

      setActivePageSubmissionId(response.id);
      registerBackgroundSubmission(response.id, problem.title, true);

      const cleanup = pollSubmission(response.id, true, async (finalSub) => {
        setActiveSubmission(finalSub);
        setIsPolling(false);
        setIsRunning(false);
        // Mark handled so background poller won't fire a duplicate toast
        markSubmissionHandled(response.id);

        try {
          const resDetails = await api.submissions.getResults(response.id);
          setResults(resDetails);
        } catch (err) {
          console.error("Failed to load results", err);
        }
      });

      pollingCleanupRef.current = cleanup;
    } catch (err: unknown) {
      setIsRunning(false);
      setIsPolling(false);
      const errorObj = err as { code?: string; status?: number; message?: string };
      if (errorObj?.code === 'RATE_LIMIT' || errorObj?.status === 429) {
        showToastError("Too many requests. Please wait before trying again.");
      } else {
        showToastError(errorObj?.message || "Failed to initiate test run.");
      }
    }
  };

  const handleSubmit = async (code: string, language: string) => {
    if (!user) {
      showToastError("Please log in to submit your solution.");
      return;
    }
    if (!problem) return;
    if (submissionCooldown > 0) {
      showToastError(`Please wait ${submissionCooldown}s before submitting again.`);
      return;
    }

    setIsSubmitting(true);
    setIsPolling(true);
    setResults(null);
    setActiveSubmission(null);
    setSubmissionCooldown(10);

    if (!isLargeScreen) {
      setMobileTab('editor');
    }

    try {
      const response = await api.submissions.create({
        problem_id: problem.id,
        language,
        source_code: code,
        run_samples_only: false,
      });

      setActivePageSubmissionId(response.id);
      registerBackgroundSubmission(response.id, problem.title, false);

      const cleanup = pollSubmission(
        response.id,
        false,
        async (finalSub) => {
          setActiveSubmission(finalSub);

          if (finalSub.status !== 'PENDING' && finalSub.status !== 'RUNNING') {
            markSubmissionHandled(response.id);
            // Invalidate user stats and submissions immediately on any terminal status
            queryClient.invalidateQueries({ queryKey: ['user-stats'] });
            queryClient.invalidateQueries({ queryKey: ['users', 'stats'] });
            queryClient.invalidateQueries({ queryKey: ['user-submissions'] });
            queryClient.invalidateQueries({ queryKey: ['problems', 'detail', slug, 'user-submissions'] });
            queryClient.invalidateQueries({ queryKey: ['daily-challenge-status'] });
            queryClient.invalidateQueries({ queryKey: ['daily-challenge'] });

            if (finalSub.status === 'ACCEPTED' && finalSub.score > 0) {
              setIsPolling(false);
              setIsSubmitting(false);
              showToastSuccess("Solution accepted! Score awarded.");
              // Auto Reset timer on accepted submission
              if (autoReset) {
                window.dispatchEvent(new CustomEvent('bugx-timer-reset-signal'));
              }
              queryClient.invalidateQueries({ queryKey: ['problems', 'detail', slug] });
              navigate(`/problems/${slug}/submissions/${response.id}`);
            } else if (finalSub.status !== 'ACCEPTED') {
              setIsPolling(false);
              setIsSubmitting(false);
              showToastError(`Submission failed: ${finalSub.status.replace('_', ' ')}`);
              try {
                const resDetails = await api.submissions.getResults(response.id);
                setResults(resDetails);
              } catch (err) {
                console.error("Failed to load results", err);
              }
              navigate(`/problems/${slug}/submissions/${response.id}`);
            }
          }
        },
        async () => {
          // Scoring finished completely
          markSubmissionHandled(response.id);
          setIsPolling(false);
          setIsSubmitting(false);
          queryClient.invalidateQueries({ queryKey: ['user-stats'] });
          queryClient.invalidateQueries({ queryKey: ['users', 'stats'] });
          queryClient.invalidateQueries({ queryKey: ['user-submissions'] });
          queryClient.invalidateQueries({ queryKey: ['problems', 'detail', slug, 'user-submissions'] });
          queryClient.invalidateQueries({ queryKey: ['problems', 'detail', slug] });
          queryClient.invalidateQueries({ queryKey: ['daily-challenge-status'] });
          queryClient.invalidateQueries({ queryKey: ['daily-challenge'] });

          try {
            const resDetails = await api.submissions.getResults(response.id);
            setResults(resDetails);
          } catch (err) {
            console.error("Failed to load results", err);
          }
          navigate(`/problems/${slug}/submissions/${response.id}`);
        }
      );

      pollingCleanupRef.current = cleanup;
    } catch (err: unknown) {
      setIsSubmitting(false);
      setIsPolling(false);
      const errorObj = err as { code?: string; status?: number; message?: string };
      if (errorObj?.code === 'RATE_LIMIT' || errorObj?.status === 429) {
        showToastError("Too many requests. Please wait before trying again.");
      } else {
        showToastError(errorObj?.message || "Failed to submit solution.");
      }
    }
  };

  if (isLoading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-12 space-y-8 animate-pulse">
        <div className="h-6 w-24 bg-dark-hover rounded" />
        <div className="space-y-4">
          <div className="h-10 w-3/4 bg-dark-hover rounded" />
          <div className="flex gap-2">
            <div className="h-5 w-16 bg-dark-hover rounded" />
            <div className="h-5 w-24 bg-dark-hover rounded" />
          </div>
        </div>
        <div className="space-y-2">
          <div className="h-4 w-full bg-dark-hover rounded" />
          <div className="h-4 w-full bg-dark-hover rounded" />
          <div className="h-4 w-5/6 bg-dark-hover rounded" />
        </div>
      </div>
    );
  }

  if (isError || !problem) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12 text-center space-y-4">
        <span className="text-4xl">404</span>
        <h2 className="text-2xl font-bold text-gray-200">Problem Not Found</h2>
        <p className="text-gray-500 text-sm max-w-md mx-auto">
          {error instanceof Error ? error.message : "The problem could not be found or has not been published yet."}
        </p>
        <Link to="/problems">
          <Button variant="outline" className="mt-4">
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Catalog
          </Button>
        </Link>
      </div>
    );
  }

  // Submissions tab layout
  const renderSubmissionsTab = () => {
    if (!user) {
      return (
        <div className="flex flex-col items-center justify-center py-16 px-6 text-center space-y-4 select-none">
          <Terminal className="w-10 h-10 text-gray-500" />
          <h3 className="text-sm font-bold text-gray-300">Sign in to view submissions</h3>
          <p className="text-xs text-gray-500 max-w-xs leading-relaxed">
            Log in to your account to view your past submission attempts and run history.
          </p>
          <Link to="/login">
            <Button size="sm" className="text-xs">Sign In</Button>
          </Link>
        </div>
      );
    }

    if (isLoadingSubmissions) {
      return (
        <div className="p-5 space-y-4 select-none">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-16 w-full bg-dark-hover/40 rounded-xl animate-pulse" />
          ))}
        </div>
      );
    }

    if (!userSubmissions || userSubmissions.items.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center py-16 px-6 text-center space-y-3 select-none">
          <CheckCircle className="w-9 h-9 text-gray-600 animate-pulse" />
          <h3 className="text-xs font-bold text-gray-400">No submissions yet</h3>
          <p className="text-[11px] text-gray-500 max-w-xs leading-relaxed">
            Submit your solution to this problem to see your results and score here.
          </p>
        </div>
      );
    }

    const formatSubmissionTime = (dateStr: string) => {
      const d = safeParseDate(dateStr);
      const formattedDate = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      const formattedTime = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });

      const now = new Date();
      const diffMs = now.getTime() - d.getTime();
      const diffMins = Math.floor(diffMs / 60000);
      const diffHours = Math.floor(diffMins / 60);

      let relative = '';
      if (diffMins < 1) relative = 'Just now';
      else if (diffMins < 60) relative = `${diffMins}m ago`;
      else if (diffHours < 24) relative = `${diffHours}h ago`;
      else {
        const diffDays = Math.floor(diffHours / 24);
        if (diffDays < 7) relative = `${diffDays}d ago`;
      }

      if (relative) {
        return `${formattedDate} ${formattedTime} (${relative})`;
      }
      return `${formattedDate} ${formattedTime}`;
    };

    const toggleSubmissionExpand = (subId: string) => {
      if (expandedSubmissionId === subId) {
        setExpandedSubmissionId(null);
      } else {
        setExpandedSubmissionId(subId);
      }
    };

    return (
      <div className="divide-y divide-dark-border/30 font-sans h-auto overflow-visible">
        {userSubmissions.items.map((sub) => {
          const isExpanded = expandedSubmissionId === sub.id;
          const isAccepted = sub.status === 'ACCEPTED';

          let statusColor = "text-rose-400 bg-rose-500/5 border-rose-500/10";
          if (isAccepted) {
            statusColor = "text-emerald-400 bg-emerald-500/5 border-emerald-500/10";
          } else if (sub.status === 'PENDING' || sub.status === 'RUNNING') {
            statusColor = "text-blue-400 bg-blue-500/5 border-blue-500/10";
          } else if (sub.status === 'TIME_LIMIT_EXCEEDED' || sub.status === 'MEMORY_LIMIT_EXCEEDED') {
            statusColor = "text-amber-400 bg-amber-500/5 border-amber-500/10";
          } else if (sub.status === 'COMPILE_ERROR') {
            statusColor = "text-orange-400 bg-orange-500/5 border-orange-500/10";
          }

          return (
            <div key={sub.id} className="transition-all hover:bg-dark-hover/10">
              {/* Submission row summary */}
              <div
                onClick={() => toggleSubmissionExpand(sub.id)}
                className="flex items-center justify-between px-5 py-3.5 cursor-pointer select-none"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={cn(
                      "px-2 py-0.5 rounded border text-[10px] font-extrabold uppercase tracking-wide",
                      statusColor
                    )}>
                      {sub.status.replace(/_/g, ' ')}
                    </span>
                    <span className="text-[10px] text-gray-500 font-mono font-medium">
                      {sub.language}
                    </span>
                  </div>
                  <div className="text-[10px] text-gray-500">
                    {formatSubmissionTime(sub.created_at)}
                  </div>
                </div>

                <div className="flex items-center gap-4 text-right shrink-0">
                  <div className="space-y-0.5">
                    {isAccepted ? (
                      <div className="text-xs font-mono font-bold text-amber-400">
                        +{sub.score} pts
                      </div>
                    ) : (
                      <div className="text-xs font-mono font-semibold text-gray-500">
                        0 pts
                      </div>
                    )}
                    <div className="text-[10px] text-gray-500 font-mono">
                      {sub.runtime_ms !== null ? `${sub.runtime_ms} ms` : '--'}
                    </div>
                  </div>
                  <ChevronRight className={cn(
                    "w-3.5 h-3.5 text-gray-500 transition-transform",
                    isExpanded && "rotate-90 text-blue-400"
                  )} />
                </div>
              </div>

              {/* Expanded details */}
              {isExpanded && (
                <div className="px-5 pb-5 pt-1 animate-fade-in border-t border-dark-border/10 bg-dark-bg/20">
                  <div className="mt-2 space-y-3">
                    {sub.error_message && (
                      <div className="p-3 bg-red-950/20 border border-red-500/20 rounded-lg text-red-400 text-xs font-mono whitespace-pre-wrap">
                        {sub.error_message}
                      </div>
                    )}

                    <div className="flex justify-between items-center select-none gap-2 flex-wrap">
                      <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">
                        Submitted Code
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => {
                            setCode(sub.source_code);
                            if (user) {
                              userStorage.setDraft(user.id, problem.slug, sub.language, sub.source_code);
                            }
                            setLanguage(sub.language as 'python' | 'javascript' | 'cpp' | 'java');
                            showToastSuccess("Loaded submission code into editor.");
                            // Scroll or tab to workspace on mobile
                            if (!isLargeScreen) {
                              setMobileTab('editor');
                            }
                          }}
                          className="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded text-[10px] font-extrabold uppercase tracking-wider transition-all active:scale-[0.97] cursor-pointer"
                        >
                          Load into Editor
                        </button>
                        <Link
                          to={`/problems/${slug}/submissions/${sub.id}`}
                          className="px-2.5 py-1 bg-dark-hover/40 hover:bg-dark-hover text-gray-300 hover:text-white rounded border border-dark-border/80 text-[10px] font-bold uppercase tracking-wider transition-all"
                        >
                          View Results
                        </Link>
                      </div>
                    </div>

                    <pre className="p-3 bg-dark-bg/60 border border-dark-border/60 rounded-lg overflow-x-auto text-[11px] font-mono text-gray-300 max-h-72 select-text whitespace-pre">
                      {sub.source_code}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  // Description view layout
  const renderDescription = () => {
    const handleNotesChange = (value: string) => {
      setNotes(value);
    };

    // Filter problemsList to get similar questions
    const similarQuestionsList = problemsList
      .filter((p: { slug: string }) => p.slug !== problem.slug)
      .slice(0, 5);

    return (
      <ProblemDescription
        problem={problem}
        user={user}
        focusMode={focusMode}
        notes={notes}
        onNotesChange={handleNotesChange}
        activeLanguage={language}
        isNotesExpanded={isNotesExpanded}
        onNotesExpandedChange={setIsNotesExpanded}
        similarQuestions={similarQuestionsList}
      />
    );
  };

  const renderDescriptionPane = () => (
    <div className="flex flex-col h-full overflow-hidden bg-[#1e1e1e]">
      {/* Tab navigation — scrollable tabs + fixed Ask AI */}
      <div className="flex items-center bg-[#252526] select-none h-[38px]" style={{ borderBottom: 'none' }}>
        {/* Scrollable tabs — shrink and scroll before Ask AI disappears */}
        <div className="flex items-center flex-1 min-w-0 overflow-x-auto x-scroll-hide px-1">
          <button
            onClick={() => setActiveTab('description')}
            className={cn(
              "px-4 py-2 text-[13px] font-medium transition-all relative cursor-pointer flex items-center gap-1.5 shrink-0",
              activeTab === 'description' ? "text-white" : "text-[#eff1f6bf] hover:text-white"
            )}
          >
            <Layout className="w-3.5 h-3.5" />
            Description
            {activeTab === 'description' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-white rounded-full" />}
          </button>
          <button
            onClick={() => { setComingSoonFeature('Editorial'); setShowComingSoon(true); }}
            className="px-4 py-2 text-[13px] font-medium text-[#eff1f6bf] hover:text-white transition-all cursor-pointer flex items-center gap-1.5 shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Editorial
          </button>
          <button
            onClick={() => { setComingSoonFeature('Solutions'); setShowComingSoon(true); }}
            className="px-4 py-2 text-[13px] font-medium text-[#eff1f6bf] hover:text-white transition-all cursor-pointer flex items-center gap-1.5 shrink-0"
          >
            <Lightbulb className="w-3.5 h-3.5" />
            Solutions
          </button>
          <button
            onClick={() => { setActiveTab('submissions'); if (user) refetchSubmissions(); }}
            className={cn(
              "px-4 py-2 text-[13px] font-medium transition-all relative cursor-pointer flex items-center gap-1.5 shrink-0",
              activeTab === 'submissions' ? "text-white" : "text-[#eff1f6bf] hover:text-white"
            )}
          >
            <Clock className="w-3.5 h-3.5" />
            Submissions
            {activeTab === 'submissions' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-white rounded-full" />}
          </button>
        </div>

        {/* Ask AI — always visible, pinned to right, never clipped */}
        <div className="shrink-0 pr-1.5 pl-1">
          <button
            onClick={toggleX}
            className={cn(
              "w-8 h-8 flex items-center justify-center rounded-full transition-all cursor-pointer overflow-hidden",
              isXOpen
                ? "ring-2 ring-amber-500/60 ring-offset-1 ring-offset-[#252526]"
                : "opacity-70 hover:opacity-100"
            )}
            title="Open AI Chatbot"
          >
            <img src="/logo_icon.svg" alt="AI" className="w-full h-full" />
          </button>
        </div>
      </div>

      {/* Content Panel */}
      <div className="flex-1 overflow-y-auto">
        {activeTab === 'description' ? renderDescription() : renderSubmissionsTab()}
      </div>
    </div>
  );

  // Editor and TestCase layout
  const renderEditorWorkspace = () => (
    <div ref={workspaceRef} className="flex flex-col h-full overflow-hidden">
      {/* Code Editor */}
      <div className="flex-1 min-h-[120px]">
        <Suspense fallback={<div className="h-full animate-pulse bg-[#111318]" aria-label="Loading code editor" />}>
          <CodeEditor
            problemSlug={problem.slug}
            templates={problem.templates}
            code={code}
            onChangeCode={handleCodeChange}
            language={language}
            onChangeLanguage={handleLanguageChange}
            onReset={handleReset}
            onLoadLastSubmission={user ? handleLoadLastSubmission : undefined}
            isLoadingLastSubmission={isLoadingLastSub}
            isRunning={isRunning}
            isSubmitting={isSubmitting}
            // eslint-disable-next-line react-hooks/refs
            onRun={() => handleRun(code, language)}
            // eslint-disable-next-line react-hooks/refs
            onSubmit={() => handleSubmit(code, language)}
            focusMode={focusMode}
            onShowComingSoon={(feat) => {
              setComingSoonFeature(feat);
              setShowComingSoon(true);
            }}
            onShowHints={handleShowHints}
            submissionCooldown={submissionCooldown}
            onToggleNotes={handleToggleNotes}
            hasNotes={notes.trim().length > 0}
            onToggleX={toggleX}
            isXOpen={isXOpen}
            onToggleDescription={() => setIsDescOpen(prev => !prev)}
            isDescriptionOpen={isDescOpen}
          />
        </Suspense>
      </div>

      {/* Guest warning banner */}
      {!user && (
        <div className="p-3 bg-amber-500/10 border-t border-b border-amber-500/25 flex flex-col sm:flex-row justify-between items-center gap-2 select-none">
          <span className="text-xs text-amber-400 font-medium">You are in preview mode. Log in to execute your code.</span>
          {!focusMode && (
            <Link to="/login">
              <Button size="sm" variant="secondary" className="text-xs h-7 py-0">Sign In</Button>
            </Link>
          )}
        </div>
      )}

      {/* Resize handle for Test Case Panel - smooth grip strip */}
              <div
            onPointerDown={handleDragStart}
            className="w-full h-3 bg-[#0a0a0c] flex items-center justify-center cursor-ns-resize select-none touch-none group relative shrink-0 hover:bg-dark-hover/50 transition-colors"
            style={{ touchAction: 'none' }}
            title="Drag to resize test panel"
          >
        <div className="w-12 h-[3px] bg-white/[0.08] group-hover:bg-white/20 rounded-full transition-colors duration-150" />
      </div>

      {/* Test Case & Result Panel */}
      {(() => {
        const pythonTemplate = problem?.templates?.find((t: { language: string; source_code?: string; template_code?: string }) => t.language === 'python')?.source_code || '';
        const getParamNames = (code: string): string[] => {
          if (!code) return [];
          const match = code.match(/def\s+[a-zA-Z0-9_]+\s*\(\s*self\s*,\s*([^)]+)\)/);
          if (!match) return [];
          const paramsStr = match[1];
          const names: string[] = [];
          let current = '';
          let bracketDepth = 0;
          for (let i = 0; i < paramsStr.length; i++) {
            const char = paramsStr[i];
            if (char === '[' || char === '(' || char === '{') {
              bracketDepth++;
            } else if (char === ']' || char === ')' || char === '}') {
              bracketDepth--;
            } else if (char === ',' && bracketDepth === 0) {
              names.push(current.trim());
              current = '';
              continue;
            }
            current += char;
          }
          if (current.trim()) {
            names.push(current.trim());
          }
          return names.map(p => {
            const parts = p.split(':');
            return parts[0].trim();
          }).filter(name => name !== '');
        };
        const paramNames = getParamNames(pythonTemplate);

        return (
          <div
            ref={testPanelRef}
            className="overflow-hidden flex-shrink-0"
            style={{
              height: `${testPanelHeight}px`,
              transition: isResizing ? 'none' : 'height 80ms linear',
              willChange: 'height',
            }}
          >
            <TestCasePanel
              testCases={problem.sample_test_cases.map(tc => ({
                id: tc.id,
                input: tc.input,
                expected_output: tc.expected_output,
                is_sample: tc.is_sample,
              }))}
              submission={activeSubmission}
              results={results}
              isPolling={isPolling}
              paramNames={paramNames}
              onMaximize={handleMaximize}
              onCollapse={handleCollapse}
              isCollapsed={testPanelHeight <= 40}
            />
          </div>
        );
      })()}
    </div>
  );

  // AI Coach panel (used in layout branches below)
  const renderCoachPanel = () => (
    <div
      className="h-full overflow-hidden rounded-xl bg-[#1a1a1d]"
      style={{ border: 'none' }}
    >
      <AiCoachPanel
        code={code}
        language={language}
        problemTitle={problem.title}
        problemStatement={problem.description || ''}
        constraints={problem.constraints || ''}
        compilerError={activeSubmission?.status === 'COMPILE_ERROR' ? activeSubmission.error_message || '' : ''}
        runtimeError={activeSubmission?.status === 'RUNTIME_ERROR' ? activeSubmission.error_message || '' : ''}
        sampleInput={problem.sample_test_cases?.[0]?.input || ''}
        problemSlug={problem.slug}
        onClose={closeCoach}
      />
    </div>
  );


  return (
    <div className={cn(
      "w-full flex flex-col overflow-hidden focus-mode-container",
      focusMode ? "h-screen p-0 bg-dark-bg" : "h-full p-1.5 pt-0",
      isResizing && "select-none"
    )}>
      {/* Focus Mode Top Bar */}
      {focusMode && (
        <div
  className="w-full h-12 bg-dark-panel/95 backdrop-blur-sm flex items-center justify-between px-4 select-none shrink-0"
  style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}
>
          {/* Left: Branding & Topic Tag */}
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 flex items-center justify-center text-amber-500">
              <BugXLogo className="w-full h-full text-amber-500 fill-current" />
            </div>
            {currentTag && (
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-white/[0.04] text-dark-text/70">
                {currentTag}
              </span>
            )}
          </div>

          {/* Center: Navigation & Timer */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => prevProblem && navigate(`/problems/${prevProblem.slug}`)}
              disabled={!prevProblem}
              className={cn(
                "px-2.5 py-1 text-xs font-semibold rounded-md transition-all flex items-center gap-1",
                prevProblem
                  ? "bg-white/[0.04] text-dark-text/80 hover:bg-white/[0.08] hover:text-dark-text cursor-pointer"
                  : "bg-transparent text-dark-text/30 cursor-not-allowed"
              )}
            >
              <ChevronLeft className="w-3 h-3" />
              <span>Prev</span>
            </button>



            <button
              onClick={() => nextProblem && navigate(`/problems/${nextProblem.slug}`)}
              disabled={!nextProblem}
              className={cn(
                "px-2.5 py-1 text-xs font-semibold rounded-md transition-all flex items-center gap-1",
                nextProblem
                  ? "bg-white/[0.04] text-dark-text/80 hover:bg-white/[0.08] hover:text-dark-text cursor-pointer"
                  : "bg-transparent text-dark-text/30 cursor-not-allowed"
              )}
            >
              <span>Next</span>
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>

          {/* Right: Exit Focus */}
          <div>
            <button
              onClick={() => {
                localStorage.setItem('bugx_focusMode', 'false');
                window.dispatchEvent(new Event('bugx-settings-changed'));
              }}
              className="px-3 py-1.5 text-xs font-bold bg-white/[0.06] text-dark-text/80 hover:text-dark-text hover:bg-white/[0.12] rounded-lg transition-all cursor-pointer"
            >
              Exit Focus
            </button>
          </div>
        </div>
      )}


      {/* Main Workspace */}
      <div className="flex-1 min-h-0">
        {focusMode ? (
          <div className="h-full overflow-y-auto bg-dark-bg">
            <div className="max-w-5xl mx-auto px-4 md:px-8 py-6 space-y-6">
              {/* Question Header & Content */}
              <div className="rounded-xl overflow-hidden shadow-lg bg-[#1e1e1e]" style={{ border: 'none', borderRadius: '18px', boxShadow: '0 1px 2px rgba(0,0,0,.2), 0 12px 40px rgba(0,0,0,.25)' }}>
                {/* Tabs & Title container inside description card */}
                <div className="p-5 pb-4 select-none bg-[#252526]" style={{ borderBottom: 'none' }}>
                  <div className="flex items-center gap-3 flex-wrap mb-4">
                    <h1 className="text-2xl font-extrabold text-gray-100 tracking-tight">
                      {problem.title}
                    </h1>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        style={
                          problem.difficulty.toLowerCase() === 'easy' ? { background: '#063b2e', color: '#34d399' } :
                          problem.difficulty.toLowerCase() === 'medium' ? { background: '#3f2b00', color: '#fbbf24' } :
                          { background: '#3b1010', color: '#f87171' }
                        }
                        className="px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider select-none shrink-0 border-none"
                      >
                        {problem.difficulty}
                      </span>
                      <span
                        style={{ background: 'rgba(79,70,229,.18)', color: '#a5b4fc' }}
                        className="px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider select-none shrink-0 border-none"
                      >
                        {problem.score_base} {problem.score_base === 1 ? 'PT' : 'PTS'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 select-none">
                    <button
                      onClick={() => setActiveTab('description')}
                      className={cn(
                        "px-4 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                        activeTab === 'description'
                          ? "bg-white/[0.08] text-white"
                          : "text-[#eff1f6bf] hover:text-white"
                      )}
                    >
                      Description
                    </button>
                    <button
                      onClick={() => {
                        setActiveTab('submissions');
                        if (user) refetchSubmissions();
                      }}
                      className={cn(
                        "px-4 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                        activeTab === 'submissions'
                          ? "bg-white/[0.08] text-white"
                          : "text-[#eff1f6bf] hover:text-white"
                      )}
                    >
                      Submissions
                    </button>
                  </div>
                </div>

                {/* Tab content panel */}
                <div className="p-0 overflow-y-visible">
                  {activeTab === 'description' ? renderDescription() : renderSubmissionsTab()}
                </div>
              </div>

              {/* Code Editor & Test Cases */}
              <div className="rounded-xl overflow-hidden shadow-lg h-[650px] bg-[#1e1e1e]" style={{ border: 'none', borderRadius: '18px', boxShadow: '0 1px 2px rgba(0,0,0,.2), 0 12px 40px rgba(0,0,0,.25)' }}>
                {renderEditorWorkspace()}
              </div>
            </div>
          </div>
        ) : isLargeScreen ? (
          isDescOpen ? (
            // Description pane is visible
            !isXOpen && !isCoachOpen ? (
              // Plain 2-pane: description | editor
              <SplitPane
                id="description-editor-split"
                left={renderDescriptionPane()}
                right={renderEditorWorkspace()}
                initialLeftWidthPercent={42}
              />
            ) : !isXOpen && isCoachOpen ? (
              // 3-pane: (description | editor) | coach
              <SplitPane
                id="coach-panel-split"
                left={
                  <SplitPane
                    id="description-editor-split"
                    left={renderDescriptionPane()}
                    right={renderEditorWorkspace()}
                    initialLeftWidthPercent={42}
                  />
                }
                right={renderCoachPanel()}
                initialLeftWidthPercent={72}
              />
            ) : isXOpen && !isCoachOpen ? (
              // 3-pane: (description | editor) | X
              <SplitPane
                id="x-panel-split"
                left={
                  <SplitPane
                    id="description-editor-split"
                    left={renderDescriptionPane()}
                    right={renderEditorWorkspace()}
                    initialLeftWidthPercent={42}
                  />
                }
                right={
                  <div
                    className="h-full overflow-hidden rounded-xl bg-[#1e1e1e]"
                    style={{ border: 'none' }}
                  >
                    <XPanel
                      code={code}
                      language={language}
                      problemTitle={problem.title}
                      problemStatement={problem.description || ''}
                      constraints={problem.constraints || ''}
                      compilerError={activeSubmission?.status === 'COMPILE_ERROR' ? activeSubmission.error_message || '' : ''}
                      runtimeError={activeSubmission?.status === 'RUNTIME_ERROR' ? activeSubmission.error_message || '' : ''}
                      sampleInput={problem.sample_test_cases?.[0]?.input || ''}
                      problemSlug={problem.slug}
                      onClose={toggleX}
                    />
                  </div>
                }
                initialLeftWidthPercent={75}
              />
            ) : (
              // Both open: (description | editor) | coach (coach wins)
              <SplitPane
                id="coach-panel-split"
                left={
                  <SplitPane
                    id="description-editor-split"
                    left={renderDescriptionPane()}
                    right={renderEditorWorkspace()}
                    initialLeftWidthPercent={42}
                  />
                }
                right={renderCoachPanel()}
                initialLeftWidthPercent={72}
              />
            )
          ) : (
            // No description pane
            !isXOpen && !isCoachOpen ? (
              <div className="flex-1 h-full min-w-0">
                {renderEditorWorkspace()}
              </div>
            ) : !isXOpen && isCoachOpen ? (
              <SplitPane
                id="coach-panel-split"
                left={renderEditorWorkspace()}
                right={renderCoachPanel()}
                initialLeftWidthPercent={70}
              />
            ) : isXOpen && !isCoachOpen ? (
              <SplitPane
                id="x-panel-split"
                left={renderEditorWorkspace()}
                right={
                  <div
                    className="h-full overflow-hidden rounded-xl bg-[#1e1e1e]"
                    style={{ border: 'none' }}
                  >
                    <XPanel
                      code={code}
                      language={language}
                      problemTitle={problem.title}
                      problemStatement={problem.description || ''}
                      constraints={problem.constraints || ''}
                      compilerError={activeSubmission?.status === 'COMPILE_ERROR' ? activeSubmission.error_message || '' : ''}
                      runtimeError={activeSubmission?.status === 'RUNTIME_ERROR' ? activeSubmission.error_message || '' : ''}
                      sampleInput={problem.sample_test_cases?.[0]?.input || ''}
                      problemSlug={problem.slug}
                      onClose={toggleX}
                    />
                  </div>
                }
                initialLeftWidthPercent={70}
              />
            ) : (
              // Both open: editor | coach (coach wins)
              <SplitPane
                id="coach-panel-split"
                left={renderEditorWorkspace()}
                right={renderCoachPanel()}
                initialLeftWidthPercent={70}
              />
            )
          )
        ) : (
          <div className="flex flex-col h-full overflow-hidden">
            {/* Mobile Tab Switcher */}
            <div className="flex items-center bg-[#252526] select-none h-[38px] px-1 border-b border-dark-border/40 shrink-0">
              <button
                onClick={() => setMobileTab('description')}
                className={cn(
                  "flex-1 py-2 text-[13px] font-medium transition-all relative cursor-pointer text-center",
                  mobileTab === 'description' ? "text-white font-bold" : "text-[#eff1f6bf]"
                )}
              >
                Description
                {mobileTab === 'description' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-violet-500 rounded-full" />}
              </button>
              <button
                onClick={() => setMobileTab('editor')}
                className={cn(
                  "flex-1 py-2 text-[13px] font-medium transition-all relative cursor-pointer text-center",
                  mobileTab === 'editor' ? "text-white font-bold" : "text-[#eff1f6bf]"
                )}
              >
                Editor
                {mobileTab === 'editor' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-violet-500 rounded-full" />}
              </button>
              <button
                onClick={() => setMobileTab('submissions')}
                className={cn(
                  "flex-1 py-2 text-[13px] font-medium transition-all relative cursor-pointer text-center",
                  mobileTab === 'submissions' ? "text-white font-bold" : "text-[#eff1f6bf]"
                )}
              >
                Submissions
                {mobileTab === 'submissions' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-violet-500 rounded-full" />}
              </button>
              <button
                onClick={() => setMobileTab('x')}
                className={cn(
                  "flex-1 py-2 text-[13px] font-medium transition-all relative cursor-pointer text-center flex items-center justify-center gap-1",
                  mobileTab === 'x' ? "text-white font-bold" : "text-[#eff1f6bf]"
                )}
              >
                X AI
                {mobileTab === 'x' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-violet-500 rounded-full" />}
              </button>
              <button
                onClick={() => setMobileTab('coach')}
                className={cn(
                  "flex-1 py-2 text-[13px] font-medium transition-all relative cursor-pointer text-center flex items-center justify-center gap-1",
                  mobileTab === 'coach' ? "text-emerald-400 font-bold" : "text-[#eff1f6bf]"
                )}
              >
                <Sparkles className="w-3 h-3" />
                Coach
                {mobileTab === 'coach' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-emerald-500 rounded-full" />}
              </button>
            </div>

            <div className={cn("flex-1 bg-[#1e1e1e] min-h-0", mobileTab !== 'editor' ? "overflow-y-auto" : "overflow-hidden")} style={{ border: 'none', borderRadius: '0 0 18px 18px' }}>
              {mobileTab === 'description' ? (
                renderDescription()
              ) : mobileTab === 'submissions' ? (
                renderSubmissionsTab()
              ) : mobileTab === 'x' ? (
                <div className="h-full bg-[#111113]">
                  <XPanel
                    code={code}
                    language={language}
                    problemTitle={problem.title}
                    problemStatement={problem.description || ''}
                    constraints={problem.constraints || ''}
                    compilerError={activeSubmission?.status === 'COMPILE_ERROR' ? activeSubmission.error_message || '' : ''}
                    runtimeError={activeSubmission?.status === 'RUNTIME_ERROR' ? activeSubmission.error_message || '' : ''}
                    sampleInput={problem.sample_test_cases?.[0]?.input || ''}
                    problemSlug={problem.slug}
                    onClose={() => setMobileTab('editor')}
                  />
                </div>
              ) : mobileTab === 'coach' ? (
                <div className="h-full bg-[#1a1a1d]">
                  <AiCoachPanel
                    code={code}
                    language={language}
                    problemTitle={problem.title}
                    problemStatement={problem.description || ''}
                    constraints={problem.constraints || ''}
                    compilerError={activeSubmission?.status === 'COMPILE_ERROR' ? activeSubmission.error_message || '' : ''}
                    runtimeError={activeSubmission?.status === 'RUNTIME_ERROR' ? activeSubmission.error_message || '' : ''}
                    sampleInput={problem.sample_test_cases?.[0]?.input || ''}
                    problemSlug={problem.slug}
                    onClose={() => setMobileTab('description')}
                  />
                </div>
              ) : (
                renderEditorWorkspace()
              )}
            </div>
          </div>
        )}
      </div>

      {showComingSoon && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={() => setShowComingSoon(false)}>
          <div className="bg-[#282828] border border-[#3e3e3e] rounded-lg p-8 max-w-sm mx-4 text-center shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="w-12 h-12 mx-auto mb-4 rounded-full bg-[#ffffff08] flex items-center justify-center">
              <Lock className="w-6 h-6 text-[#eff1f660]" />
            </div>
            <h3 className="text-lg font-semibold text-white mb-2">{comingSoonFeature}</h3>
            <p className="text-[13px] text-[#eff1f6bf] mb-6">This feature is coming soon. Stay tuned for updates!</p>
            <button
              onClick={() => setShowComingSoon(false)}
              className="px-6 py-2 bg-[#ffffff14] hover:bg-[#ffffff1f] text-white text-[13px] font-medium rounded-lg transition-all cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}

      {/* Enter Cinematic Overlay */}
      {enterOverlay && (
        <div
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#05070a] select-none pointer-events-none"
          style={{ animation: 'focusModeEnterOverlay 1.5s cubic-bezier(0.25, 1, 0.5, 1) forwards' }}
        >
          <div className="flex flex-col items-center gap-4 text-center" style={{ animation: 'focusModeLogoFade 1.2s cubic-bezier(0.25, 1, 0.5, 1) forwards' }}>
            <div className="w-16 h-16 flex items-center justify-center text-amber-500 drop-shadow-[0_0_15px_rgba(245,158,11,0.25)]">
              <BugXLogo className="w-full h-full text-amber-500 fill-current" />
            </div>
            <p className="text-[11px] font-bold text-gray-400 tracking-widest uppercase">
              Focus Mode
            </p>
          </div>
        </div>
      )}

      {/* Exit Cinematic Overlay */}
      {exitOverlay && (
        <div
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#05070a] select-none pointer-events-none"
          style={{ animation: 'focusModeExitOverlay 1.2s cubic-bezier(0.25, 1, 0.5, 1) forwards' }}
        >
          <div className="flex flex-col items-center gap-4 text-center" style={{ animation: 'focusModeLogoFade 1.2s cubic-bezier(0.25, 1, 0.5, 1) forwards' }}>
            <div className="w-16 h-16 flex items-center justify-center text-amber-500 drop-shadow-[0_0_15px_rgba(245,158,11,0.25)]">
              <BugXLogo className="w-full h-full text-amber-500 fill-current" />
            </div>
            <p className="text-[11px] font-bold text-gray-400 tracking-widest uppercase">
              Normal Mode
            </p>
          </div>
        </div>
      )}

    </div>
  );
};

export const ProblemDetailPage: React.FC = () => {
  return (
    <XProvider>
      <AiCoachProvider>
        <ProblemDetailInner />
      </AiCoachProvider>
    </XProvider>
  );
};

