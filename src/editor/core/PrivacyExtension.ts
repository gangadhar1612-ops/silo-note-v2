import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import {
  createPrivacyPlugin,
  PRIVACY_PLUGIN_KEY,
  type PrivacyPluginConfig,
} from '../privacy/PrivacyPlugin';

export interface PrivacyExtensionOptions {
  initialConfig: PrivacyPluginConfig;
}

export const PrivacyExtension = Extension.create<PrivacyExtensionOptions>({
  name: 'veildocPrivacy',

  addOptions() {
    return {
      initialConfig: {
        enabled: true,
        style: 'scramble',
        revealScope: '1-word',
        peekSentence: false,
        blurPx: 7,
        suppressScreenReader: false,
      },
    };
  },

  addProseMirrorPlugins() {
    return [createPrivacyPlugin(this.options.initialConfig)];
  },
});

export function dispatchPrivacyMeta(
  editor: Editor | null,
  partial: Partial<PrivacyPluginConfig>,
): void {
  if (!editor || editor.isDestroyed) return;
  const { view } = editor;
  const tr = view.state.tr
    .setMeta(PRIVACY_PLUGIN_KEY, partial)
    .setMeta('addToHistory', false);
  view.dispatch(tr);
}
