import React, { useState, useRef, useEffect, startTransition } from 'react';
import Editor, { type BeforeMount, type OnMount } from '@monaco-editor/react';
import { ensureMonacoLocalLoader } from '../../../shared/lib/monacoLoader';

ensureMonacoLocalLoader();
import { RotateCcw, ChevronDown, Lightbulb, Maximize2, Play, CloudUpload, StickyNote, BookOpen, Sparkles } from 'lucide-react';
import { cn } from '../../../shared/lib/cn';
import { useX } from '../../x/XContext';
import { useAuth } from '../../../features/auth/useAuth';
import { userStorage } from '../../../shared/lib/userState';

interface Template {
  language: string;
  source_code?: string;
  template_code?: string;
}

interface CodeEditorProps {
  problemSlug: string;
  templates: Template[];
  code: string;
  onChangeCode: (code: string) => void;
  language: 'python' | 'javascript' | 'cpp' | 'java';
  onChangeLanguage: (lang: 'python' | 'javascript' | 'cpp' | 'java') => void;
  onReset: () => void;
  onLoadLastSubmission?: () => void;
  isLoadingLastSubmission?: boolean;
  isRunning?: boolean;
  isSubmitting?: boolean;
  onRun?: () => void;
  onSubmit?: () => void;
  focusMode?: boolean;
  onShowComingSoon?: (feature: string) => void;
  onShowHints?: () => void;
  submissionCooldown?: number;
  isFinished?: boolean;
  onToggleNotes?: () => void;
  hasNotes?: boolean;
  onToggleX?: () => void;
  isXOpen?: boolean;
  onToggleDescription?: () => void;
  isDescriptionOpen?: boolean;
  hideHints?: boolean;
}

const LANGUAGE_OPTIONS = [
  { value: 'python', label: 'Python' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'cpp', label: 'C++' },
  { value: 'java', label: 'Java' },
] as const;

export const CodeEditor: React.FC<CodeEditorProps> = ({
  code,
  onChangeCode,
  language,
  onChangeLanguage,
  onReset,
  // onLoadLastSubmission is passed but unused in editor
  // isLoadingLastSubmission is passed but unused in editor
  isRunning = false,
  isSubmitting = false,
  onRun,
  onSubmit,
  onShowComingSoon,
  onShowHints,
  submissionCooldown = 0,
  isFinished = false,
  onToggleNotes,
  hasNotes = false,
  onToggleX,
  isXOpen = false,
  onToggleDescription,
  isDescriptionOpen = true,
  hideHints = false,
}) => {
  const xCtx = useX();
  const hasUnread = xCtx ? xCtx.messages.length > 0 && !xCtx.isOpen : false;
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [isDarkTheme, setIsDarkTheme] = useState(() => !document.documentElement.classList.contains('light'));
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Font size with localStorage persistence
  const { user } = useAuth();
  const getInitialFontSize = () => {
    if (user) {
      const saved = userStorage.getFontSize(user.id);
      if (saved) return Math.min(Math.max(saved, 10), 28);
    }
    const savedGlobal = localStorage.getItem('editor_font_size');
    return savedGlobal ? Math.min(Math.max(Number(savedGlobal), 10), 28) : 13;
  };
  const [fontSize, setFontSize] = useState(getInitialFontSize);
  const [tabSize, setTabSize] = useState(() => Number(localStorage.getItem('editor_tab_size') || '4'));

  // Real-time cursor, selection and save state tracking
  const [cursorPos, setCursorPos] = useState({ line: 1, column: 1 });
  const [selectedCode, setSelectedCode] = useState('');
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Reference to the Monaco editor instance for wheel propagation
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const editorRef = useRef<any>(null);
  // Reference to the Monaco namespace (needed for Range in executeEdits)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const monacoRef = useRef<any>(null);

  useEffect(() => {
    return () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if ((window as any).bugxActiveEditor === editorRef.current) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any).bugxActiveEditor = null;
      }
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  }, []);

  // Apply code from X AI panel imperatively (controlled `value` prop alone won't
  // update Monaco once the user has typed and Monaco owns its own model).
  useEffect(() => {
    const handler = (e: Event) => {
      const ce = e as CustomEvent<{ code: string; mode: 'replace' | 'insert' }>;
      const editor = editorRef.current;
      if (!editor) {
        console.warn("CodeEditor: editorRef.current is null! Cannot apply code.");
        return;
      }

      if (ce.detail.mode === 'replace') {
        const model = editor.getModel();
        if (model) {
          editor.executeEdits('x-apply-replace', [{
            range: model.getFullModelRange(),
            text: ce.detail.code,
            forceMoveMarkers: true,
          }]);
        } else {
          editor.setValue(ce.detail.code);
        }
        // Scroll to top after replacement
        editor.setScrollPosition({ scrollTop: 0 });
      } else {
        // Insert below cursor (or at end of file)
        const monacoInst = monacoRef.current;
        const model = editor.getModel();
        if (model && monacoInst) {
          const position = editor.getPosition() || { lineNumber: model.getLineCount(), column: 1 };
          const lastCol = model.getLineMaxColumn(position.lineNumber);
          editor.executeEdits('x-apply-insert', [{
            range: new monacoInst.Range(
              position.lineNumber, lastCol,
              position.lineNumber, lastCol
            ),
            text: '\n' + ce.detail.code,
            forceMoveMarkers: true,
          }]);
        } else if (editor) {
          // Fallback: just append via setValue
          const current = editor.getValue();
          editor.setValue(current + '\n' + ce.detail.code);
        }
      }
    };
    window.addEventListener('x-apply-code-to-editor', handler);
    return () => window.removeEventListener('x-apply-code-to-editor', handler);
  }, []);

  // Callback refs to avoid stale closures in Monaco actions
  const onRunRef = useRef(onRun);
  const onSubmitRef = useRef(onSubmit);

  useEffect(() => {
    onRunRef.current = onRun;
    onSubmitRef.current = onSubmit;
  }, [onRun, onSubmit]);

  // Sync font size when user loads or changes.
  // Deferred via startTransition so we avoid a synchronous setState-in-effect
  // cascade that the linter (react-hooks/set-state-in-effect) correctly flags.
  useEffect(() => {
    if (!user) return;
    const saved = userStorage.getFontSize(user.id);
    if (!saved) return;
    const clamped = Math.min(Math.max(saved, 10), 28);
    startTransition(() => setFontSize(clamped));
  }, [user]);

  // const changeFontSize = (delta: number) => {
  //   setFontSize(prev => {
  //     const next = Math.min(Math.max(prev + delta, 10), 28);
  //     localStorage.setItem('editor_font_size', String(next));
  //     if (user) {
  //       userStorage.setFontSize(user.id, next);
  //     }
  //     return next;
  //   });
  // };

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Live settings update (font size & tab size) from Settings modal
  useEffect(() => {
    const handler = () => {
      const savedFont = Number(localStorage.getItem('editor_font_size'));
      if (savedFont && savedFont !== fontSize) {
        setFontSize(Math.min(Math.max(savedFont, 10), 28));
        if (user) userStorage.setFontSize(user.id, savedFont);
      }
      const savedTab = Number(localStorage.getItem('editor_tab_size') || '4');
      if (savedTab && savedTab !== tabSize) {
        setTabSize(savedTab);
      }
    };
    window.addEventListener('bugx-settings-changed', handler);
    return () => window.removeEventListener('bugx-settings-changed', handler);
  }, [fontSize, tabSize, user]);

  // Observe theme changes on <html> element
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDarkTheme(!document.documentElement.classList.contains('light'));
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  const getMonacoLanguage = (lang: 'python' | 'javascript' | 'cpp' | 'java') => {
    if (lang === 'python') return 'python';
    if (lang === 'javascript') return 'javascript';
    if (lang === 'cpp') return 'cpp';
    return 'java';
  };

  const currentLangOption = LANGUAGE_OPTIONS.find(l => l.value === language) || LANGUAGE_OPTIONS[0];

  const handleBeforeMount: BeforeMount = (monaco) => {
    monaco.editor.defineTheme('bugx-dark', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '8b949e', fontStyle: 'italic' },
        { token: 'string', foreground: 'a5d6ff' },
        { token: 'keyword', foreground: 'ff7b72' },
        { token: 'type', foreground: 'ff7b72' },
        { token: 'identifier', foreground: 'e6edf3' },
        { token: 'function', foreground: 'd2a8ff' },
        { token: 'variable', foreground: 'ffa657' },
        { token: 'number', foreground: 'ffa657' },
        { token: 'operator', foreground: 'e6edf3' },
        { token: 'delimiter', foreground: 'e6edf3' },
      ],
      colors: {
        'editor.background': '#1e1e1e',
        'editor.foreground': '#e6edf3',
        'editor.lineHighlightBackground': '#2a2a2a',
        'editorCursor.foreground': '#ffffff',
        'editor.selectionBackground': '#264f78',
        'editorLineNumber.foreground': '#555555',
        'editorLineNumber.activeForeground': '#aaaaaa',
        'editor.selectionHighlightBackground': '#264f7844',
        'editorIndentGuide.background': '#333333',
        'editorIndentGuide.activeBackground': '#555555',
        'editorBracketMatch.background': '#264f7833',
        'editorBracketMatch.border': '#58a6ff55',
      },
    });

    monaco.editor.defineTheme('bugx-light', {
      base: 'vs',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '64748b', fontStyle: 'italic' },
        { token: 'string', foreground: '059669' },
        { token: 'keyword', foreground: 'dc2626' },
        { token: 'type', foreground: 'dc2626' },
        { token: 'identifier', foreground: '0f172a' },
        { token: 'function', foreground: '7c3aed' },
        { token: 'variable', foreground: 'd97706' },
        { token: 'number', foreground: 'd97706' },
        { token: 'operator', foreground: '0f172a' },
        { token: 'delimiter', foreground: '0f172a' },
      ],
      colors: {
        'editor.background': '#f8fafc',
        'editor.foreground': '#0f172a',
        'editor.lineHighlightBackground': '#f1f5f9',
        'editorCursor.foreground': '#2563eb',
        'editor.selectionBackground': '#bfdbfe',
        'editorLineNumber.foreground': '#94a3b8',
        'editorLineNumber.activeForeground': '#0f172a',
        'editor.selectionHighlightBackground': '#bfdbfe44',
        'editorIndentGuide.background': '#e2e8f0',
        'editorIndentGuide.activeBackground': '#cbd5e1',
        'editorBracketMatch.background': '#bfdbfe33',
        'editorBracketMatch.border': '#2563eb55',
      },
    });
  };

  const handleEditorDidMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).bugxActiveEditor = editor;

    // Add Run shortcut (Ctrl + Enter)
    editor.addAction({
      id: 'bugx-run-code',
      label: 'Run Code',
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
      precondition: undefined,
      keybindingContext: undefined,
      contextMenuGroupId: 'navigation',
      contextMenuOrder: 1.5,
      run: () => { onRunRef.current?.(); }
    });

    // Add Submit shortcut (Ctrl + Shift + Enter)
    editor.addAction({
      id: 'bugx-submit-code',
      label: 'Submit Solution',
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Enter],
      precondition: undefined,
      keybindingContext: undefined,
      contextMenuGroupId: 'navigation',
      contextMenuOrder: 1.6,
      run: () => { onSubmitRef.current?.(); }
    });

    // Add Ask X shortcut & context menu action (Ctrl + Shift + X)
    editor.addAction({
      id: 'bugx-ask-x',
      label: 'Ask X about selected code',
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyX],
      precondition: undefined,
      keybindingContext: undefined,
      contextMenuGroupId: 'navigation',
      contextMenuOrder: 1.4,
      run: (ed: Parameters<OnMount>[0]) => {
        const selection = ed.getSelection();
        const model = ed.getModel();
        let targetCode = ed.getValue();
        if (selection && model && !selection.isEmpty()) {
          targetCode = model.getValueInRange(selection);
        }
        window.dispatchEvent(new CustomEvent('bugx-ask-x-selection', { detail: { code: targetCode } }));
      }
    });

    // Track cursor location and text selection in real time
    editor.onDidChangeCursorPosition((e: { position: { lineNumber: number; column: number } }) => {
      setCursorPos({ line: e.position.lineNumber, column: e.position.column });
    });

    editor.onDidChangeCursorSelection((e) => {
      const selection = e.selection;
      const model = editor.getModel();
      if (selection && model && !selection.isEmpty()) {
        const text = model.getValueInRange(selection);
        setSelectedCode(text.trim());
      } else {
        setSelectedCode('');
      }
    });

    // Track model content changes to simulate real-time DB autosaving
    editor.onDidChangeModelContent(() => {
      setSaveStatus('saving');
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
      saveTimeoutRef.current = setTimeout(() => {
        setSaveStatus('saved');
      }, 750);
    });

    // Propagate wheel events to the page when editor is at scroll boundary
    const editorDomNode = editor.getDomNode();
    if (editorDomNode) {
      editorDomNode.addEventListener('wheel', (e: WheelEvent) => {
        const scrollTop = editor.getScrollTop();
        const scrollHeight = editor.getScrollHeight();
        const layoutInfo = editor.getLayoutInfo();
        const contentHeight = layoutInfo.height;

        const atTop = scrollTop <= 0 && e.deltaY < 0;
        const atBottom = scrollTop + contentHeight >= scrollHeight - 1 && e.deltaY > 0;

        if (atTop || atBottom) {
          // Allow the page to scroll naturally
          e.stopPropagation();
          window.scrollBy({ top: e.deltaY, behavior: 'auto' });
        }
      }, { passive: true, capture: true });
    }
  };

  // Format code action
  // const handleFormat = () => {
  //   editorRef.current?.getAction('editor.action.formatDocument')?.run();
  // };

  // Expand editor to full screen
  const handleExpand = () => {
    const el = document.getElementById('bugx-editor-container');
    if (el) {
      if (!document.fullscreenElement) {
        el.requestFullscreen?.();
      } else {
        document.exitFullscreen?.();
      }
    }
  };

  return (
    <div id="bugx-editor-container" className="flex flex-col h-full bg-[#1e1e1e] overflow-hidden rounded-xl shadow-lg">

      {/* ── Header bar: "</>  Code" title */}
      <div
        className="flex items-center gap-2 px-4 bg-[#252526] select-none shrink-0 h-[38px] border-b border-white/[0.04]"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" className="text-emerald-400 shrink-0">
          <path d="M8 6L2 12L8 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          <path d="M16 6L22 12L16 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        <span className="text-[13px] font-semibold text-gray-200 tracking-wide">Code</span>
      </div>

      {/* ── Toolbar: Language (left) | Icons (right) */}
      <div
        className="flex items-center justify-between px-3 py-1.5 bg-[#1e1e1e] select-none shrink-0"
        style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}
      >
        {/* LEFT: Language Selector */}
        <div ref={dropdownRef} className="relative">
          <button
            onClick={() => setDropdownOpen(!dropdownOpen)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold text-gray-300 hover:text-white hover:bg-white/[0.06] transition-all cursor-pointer"
          >
            <span>{currentLangOption.label}</span>
            <ChevronDown className={cn("w-3 h-3 text-gray-500 transition-transform", dropdownOpen && "rotate-180")} />
          </button>

          {dropdownOpen && (
            <div className="absolute top-full left-0 mt-1 w-36 bg-[#1e1e1e] rounded-lg shadow-2xl z-50 overflow-hidden py-1"
              style={{ border: '1px solid rgba(255,255,255,0.08)' }}>
              {LANGUAGE_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  onClick={() => { onChangeLanguage(opt.value); setDropdownOpen(false); }}
                  className={cn(
                    "w-full flex items-center justify-between px-3 py-2 text-xs font-medium transition-all cursor-pointer",
                    language === opt.value
                      ? "text-emerald-400 bg-emerald-500/10"
                      : "text-gray-400 hover:text-gray-200 hover:bg-white/[0.05]"
                  )}
                >
                  <span>{opt.label}</span>
                  {language === opt.value && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* RIGHT: Icon Toolbar & Contextual Ask X Button */}
        <div className="flex items-center gap-1.5">
          {selectedCode && (
            <button
              onClick={() => {
                if (!isXOpen) onToggleX?.();
                window.dispatchEvent(new CustomEvent('bugx-ask-x-selection', { detail: { code: selectedCode } }));
              }}
              className="group relative flex items-center gap-2 px-3 py-1 rounded-lg bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-purple-500/10 hover:from-amber-500/20 hover:via-amber-500/15 hover:to-purple-500/20 border border-amber-500/30 hover:border-amber-400/60 text-gray-100 transition-all duration-300 shadow-lg shadow-amber-500/5 hover:shadow-amber-500/15 cursor-pointer select-none animate-fade-in active:scale-95"
              title="Ask X AI to explain or analyze selected code snippet"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400 group-hover:rotate-12 transition-transform duration-300" />
              <span className="text-xs font-semibold tracking-wide text-gray-100 group-hover:text-amber-200 transition-colors">
                Ask X
              </span>
              <span className="px-1.5 py-0.5 text-[10px] font-mono font-medium bg-white/[0.08] group-hover:bg-amber-400/20 text-amber-300/90 rounded border border-white/[0.08] transition-colors">
                {selectedCode.split('\n').length} {selectedCode.split('\n').length === 1 ? 'line' : 'lines'}
              </span>
            </button>
          )}

          {/* X AI Toggle */}
          {onToggleX && (
            <button
              onClick={onToggleX}
              className={cn(
                'group relative flex items-center justify-center w-7 h-7 bg-transparent hover:bg-white/[0.06] rounded-lg transition-all duration-200 cursor-pointer select-none',
                isXOpen
                  ? 'opacity-100 text-amber-400'
                  : 'opacity-70 hover:opacity-100 text-gray-300 hover:text-amber-300'
              )}
              title="Toggle X AI"
            >
              {hasUnread && (
                <span className="absolute top-1 right-1 w-1.5 h-1.5 bg-amber-400 rounded-full animate-pulse ring-1 ring-black/40" />
              )}
              <svg
                viewBox="0 0 24 24"
                className="w-4 h-4 transition-transform duration-300 group-hover:scale-110 drop-shadow-[0_0_6px_rgba(245,158,11,0.3)]"
                fill="none"
              >
                <path d="M18 6L6 18" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                <path d="M6 6L18 18" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              </svg>
            </button>
          )}

          {/* Description Toggle */}
          {onToggleDescription && (
            <button
              onClick={onToggleDescription}
              className={cn(
                'relative flex items-center justify-center w-7 h-7 transition-all cursor-pointer select-none',
                isDescriptionOpen
                  ? 'text-white opacity-100'
                  : 'text-gray-400 opacity-65 hover:opacity-100'
              )}
              title="Toggle Description Panel"
            >
              <BookOpen className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Reset */}
          <button
            onClick={onReset}
            className="w-7 h-7 flex items-center justify-center rounded-md text-gray-500 hover:text-gray-200 hover:bg-white/[0.06] transition-all cursor-pointer"
            title="Reset code to template"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          {/* Expand */}
          <button
            onClick={handleExpand}
            className="w-7 h-7 flex items-center justify-center rounded-md text-gray-500 hover:text-gray-200 hover:bg-white/[0.06] transition-all cursor-pointer"
            title="Fullscreen"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* ── Monaco Editor */}
      <div className="flex-1 min-h-0 relative overflow-hidden" style={{ background: '#1e1e1e' }}>
        <Editor
          height="100%"
          language={getMonacoLanguage(language)}
          value={code}
          onChange={(val) => onChangeCode(val || '')}
          beforeMount={handleBeforeMount}
          onMount={handleEditorDidMount}
          theme={isDarkTheme ? 'bugx-dark' : 'bugx-light'}
          loading={
            <div className="absolute inset-0 flex flex-col gap-2.5 p-5" style={{ background: '#1e1e1e' }}>
              {[72, 55, 88, 40, 65, 78, 30, 50, 70, 45, 82, 38].map((w, i) => (
                <div
                  key={i}
                  className="h-[13px] rounded-sm animate-pulse"
                  style={{
                    width: `${w}%`,
                    background: 'linear-gradient(90deg, #2a2a2a 0%, #333 50%, #2a2a2a 100%)',
                    animationDelay: `${i * 80}ms`,
                    animationDuration: '1.8s',
                  }}
                />
              ))}
            </div>
          }

          options={{
            fontSize: fontSize,
            fontFamily: "'Fira Code', 'JetBrains Mono', 'Menlo', monospace",
            minimap: { enabled: false },
            lineNumbersMinChars: 3,
            cursorBlinking: 'smooth',
            cursorSmoothCaretAnimation: 'on',
            padding: { top: 12, bottom: 12 },
            tabSize: tabSize,
            insertSpaces: true,
            scrollbar: {
              verticalScrollbarSize: 5,
              horizontalScrollbarSize: 5,
              useShadows: false,
            },
            alwaysConsumeMouseWheel: false,
            scrollBeyondLastLine: false,
            overviewRulerLanes: 0,
            renderLineHighlight: 'gutter',
            automaticLayout: true,
            readOnly: isFinished,
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
          } as any}
        />
      </div>

      {/* ── Status Bar */}
      <div
        className="flex items-center justify-between px-4 h-[34px] bg-[#1e1e1e] select-none shrink-0"
        style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}
      >
        {/* Left: Save status & Actions */}
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 text-[11px] font-mono mr-1">
            {saveStatus === 'saving' ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500/80 animate-pulse" />
                <span className="text-gray-500">Saving...</span>
              </>
            ) : (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500/70" />
                <span className="text-gray-500">Saved</span>
              </>
            )}
          </div>

          {/* Action Buttons (Hint, Run, Submit, Notes) */}
          <div className="flex items-center gap-2">
            {isRunning ? (
              <button
                disabled
                className="h-6 px-2 rounded bg-[#282828] border border-[#3e3e3e] text-gray-500 flex items-center justify-center gap-1 text-[10px] font-semibold cursor-not-allowed"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-gray-500 animate-pulse" />
                <span>Running...</span>
              </button>
            ) : isSubmitting ? (
              <button
                disabled
                className="h-6 px-2 rounded bg-[#282828] border border-emerald-500/20 text-emerald-500 flex items-center justify-center gap-1 text-[10px] font-semibold cursor-not-allowed"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span>Submitting...</span>
              </button>
            ) : (
              <div className="flex items-center bg-[#282828] rounded border border-white/[0.06] p-0.5 h-6">
                {/* Hint Button */}
                {!hideHints && (
                  <>
                    <button
                      onClick={() => onShowHints ? onShowHints() : onShowComingSoon?.('Hints')}
                      className="h-full px-2 rounded-[3px] bg-transparent text-gray-400 hover:text-white transition-all cursor-pointer flex items-center justify-center active:scale-95"
                      title="View Hints"
                    >
                      <Lightbulb className="w-3.5 h-3.5 text-gray-450 hover:text-yellow-400 transition-colors" />
                    </button>

                    {/* Vertical Separator Line */}
                    <div className="w-px h-3 bg-white/[0.06]" />
                  </>
                )}

                {/* Run Code Button */}
                <button
                  onClick={onRun}
                  disabled={isRunning || isSubmitting || isFinished}
                  className="h-full px-2 rounded-[3px] bg-transparent text-gray-400 hover:text-white transition-all cursor-pointer flex items-center justify-center active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                  title="Run Code"
                >
                  <Play className="w-3 h-3 fill-current text-gray-450 hover:text-white" />
                </button>

                {/* Vertical Separator Line */}
                <div className="w-px h-3 bg-white/[0.06]" />

                {/* Submit Solution Button */}
                <button
                  onClick={onSubmit}
                  disabled={isRunning || isSubmitting || submissionCooldown > 0 || isFinished}
                  className="h-full px-2.5 rounded-[3px] bg-transparent text-emerald-500 hover:text-emerald-400 hover:bg-emerald-500/10 transition-all cursor-pointer flex items-center justify-center gap-1 text-[11px] font-bold active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                  title="Submit Solution"
                >
                  <CloudUpload className="w-3.5 h-3.5 text-emerald-500" />
                  <span>{submissionCooldown > 0 ? `Retry ${submissionCooldown}s` : 'Submit'}</span>
                </button>
              </div>
            )}

            {/* Note Button */}
            {onToggleNotes && (
              <button
                onClick={onToggleNotes}
                className={cn(
                  "w-6 h-6 rounded transition-all cursor-pointer flex items-center justify-center relative select-none",
                  hasNotes
                    ? "bg-blue-600/10 text-blue-400 hover:bg-blue-600/20"
                    : "bg-[#282828] text-gray-450 hover:text-gray-200 hover:bg-dark-hover"
                )}
                title="Write Notes"
              >
                <StickyNote className="w-3.5 h-3.5" />
                {hasNotes && (
                  <span className="absolute top-0.5 right-0.5 w-1 h-1 bg-blue-500 rounded-full animate-pulse" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Right: Cursor position */}
        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono text-gray-600">
            Ln {cursorPos.line}, Col {cursorPos.column}
          </span>
        </div>
      </div>
    </div>
  );
};

