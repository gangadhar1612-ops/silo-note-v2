import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import {
  AUTOCORRECT_PLUGIN_KEY,
  createAutocorrectPlugin,
  type AutocorrectCallbacks,
  type AutocorrectPluginConfig,
} from './AutocorrectPlugin';

export interface AutocorrectExtensionOptions {
  initialConfig: AutocorrectPluginConfig;
  callbacks?: AutocorrectCallbacks;
}

export const AutocorrectExtension = Extension.create<AutocorrectExtensionOptions>({
  name: 'project16Autocorrect',

  addOptions() {
    return {
      initialConfig: {
        mode: 'auto',
        dictVersion: 0,
      },
      callbacks: {},
    };
  },

  addProseMirrorPlugins() {
    return [createAutocorrectPlugin(this.options.initialConfig, this.options.callbacks)];
  },
});

export function dispatchAutocorrectMeta(
  editor: Editor | null,
  partial: Partial<AutocorrectPluginConfig>,
): void {
  if (!editor || editor.isDestroyed) return;
  const { view } = editor;
  const tr = view.state.tr
    .setMeta(AUTOCORRECT_PLUGIN_KEY, { config: partial })
    .setMeta('addToHistory', false);
  view.dispatch(tr);
}
