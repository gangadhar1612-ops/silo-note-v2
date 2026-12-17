/**
 * ClipboardGuard: Prevents accidental OS clipboard plaintext leaks while
 * Screen Shield is active, while retaining an in-app safe clipboard and
 * offering an explicit one-click "Copy Plaintext Once" override.
 */

export interface InternalClipboardEntry {
  text: string;
  html: string;
  timestamp: number;
}

class ClipboardGuardController {
  private internalBuffer: InternalClipboardEntry | null = null;
  private onBlockedCallback: ((entry: InternalClipboardEntry) => void) | null = null;

  setOnBlocked(cb: ((entry: InternalClipboardEntry) => void) | null) {
    this.onBlockedCallback = cb;
  }

  captureBlockedCopy(text: string, html: string) {
    this.internalBuffer = {
      text,
      html,
      timestamp: Date.now(),
    };
    this.onBlockedCallback?.(this.internalBuffer);
  }

  getInternalBuffer(): InternalClipboardEntry | null {
    return this.internalBuffer;
  }

  clearInternalBuffer() {
    this.internalBuffer = null;
  }

  async allowCopyOnce(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }
}

export const clipboardGuard = new ClipboardGuardController();
