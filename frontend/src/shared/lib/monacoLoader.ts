import * as monaco from 'monaco-editor';
import { loader } from '@monaco-editor/react';
import editorWorker from 'monaco-editor/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/language/json/json.worker?worker';
import cssWorker from 'monaco-editor/language/css/css.worker?worker';
import htmlWorker from 'monaco-editor/language/html/html.worker?worker';
import tsWorker from 'monaco-editor/language/typescript/ts.worker?worker';

let initialized = false;

/**
 * Configure @monaco-editor/react to use the locally bundled monaco-editor package
 * and Vite workers instead of fetching scripts from external CDNs.
 */
export function ensureMonacoLocalLoader(): void {
  if (initialized) return;
  initialized = true;

  if (typeof self !== 'undefined') {
    const scope = self as unknown as {
      MonacoEnvironment?: { getWorker: (id: string, label: string) => Worker };
    };
    scope.MonacoEnvironment = {
      getWorker(_id: string, label: string) {
        if (label === 'json') return new jsonWorker();
        if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker();
        if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker();
        if (label === 'typescript' || label === 'javascript') return new tsWorker();
        return new editorWorker();
      },
    };
  }

  loader.config({ monaco });
}
