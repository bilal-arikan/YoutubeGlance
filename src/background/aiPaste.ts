/**
 * Prompt delivery into AI chat pages.
 *
 * `pasteIntoAIPlatform` is injected with chrome.scripting.executeScript, which
 * serialises the function source. It MUST stay self-contained: no imports and
 * no references to anything outside its own body.
 */

export interface DeliveryOutcome {
  /** The prompt is in the composer (inline text or a "Pasted text" attachment). */
  pasted: boolean;
  /** The prompt was submitted (only attempted when auto-send is on). */
  sent: boolean;
  mode?: 'inline' | 'attachment';
  error?: string;
}

export async function pasteIntoAIPlatform(
  text: string,
  autoSend: boolean,
  readAloud: boolean,
  platform: string,
): Promise<DeliveryOutcome> {
  interface PlatformConfig {
    editorSelectors: string[];
    sendSelectors: string[];
    /** Try the Enter key before clicking a send button. */
    sendViaEnter?: boolean;
    readAloudMethod?: 'direct' | 'menu';
    readAloudMenuSelectors?: string[];
    readAloudSelectors?: string[];
    streamingIndicatorSelectors?: string[];
  }

  // Selectors cover the current UI first, then older layouts. English and
  // Turkish labels are listed because the UI language follows the account.
  const PLATFORM_CONFIG: Record<string, PlatformConfig> = {
    chatgpt: {
      editorSelectors: [
        '#prompt-textarea[contenteditable="true"]',
        'div.ProseMirror[contenteditable="true"]',
        '#prompt-textarea',
      ],
      sendSelectors: [
        'button[data-testid="send-button"]',
        '#composer-submit-button',
        'button[aria-label="Send prompt"]',
        'button[aria-label="Send"]',
        'button[aria-label="Gönder"]',
        'form button[type="submit"]',
      ],
      readAloudMethod: 'menu',
      readAloudMenuSelectors: [
        'button[aria-label="More actions"]',
        'button[aria-label*="action" i]',
        'button[aria-label*="Daha fazla" i]',
        'button[aria-label*="İşlem" i]',
      ],
      readAloudSelectors: [
        'div[role="menuitem"][aria-label="Read aloud"]',
        'div[role="menuitem"][aria-label*="Sesli oku" i]',
        'div[role="menuitem"][aria-label*="Read aloud" i]',
        '[role="menuitem"][data-testid*="voice"]',
      ],
      streamingIndicatorSelectors: [
        'button[data-testid="stop-button"]',
        'button[aria-label="Stop generating"]',
        'button[aria-label*="Stop streaming" i]',
        'button[aria-label*="Oluşturmayı durdur" i]',
      ],
    },
    claude: {
      editorSelectors: [
        'div[data-testid="chat-input"][contenteditable="true"]',
        'div.ProseMirror[contenteditable="true"]',
        'fieldset div[contenteditable="true"]',
      ],
      sendSelectors: [
        'button[data-testid="chat-input-send"]',
        'button[aria-label="Send message"]',
        'button[aria-label="Send Message"]',
        'button[aria-label*="Mesaj" i]',
        'fieldset button[type="submit"]',
      ],
    },
    gemini: {
      editorSelectors: [
        'div[data-test-id="prompt-input"][contenteditable="true"]',
        'form div[data-lexical-editor="true"][contenteditable="true"]',
        'rich-textarea .ql-editor[contenteditable="true"]',
        'rich-textarea div[contenteditable="true"]',
        'div.ql-editor[role="textbox"]',
      ],
      sendSelectors: [
        'button[aria-label="Mesaj gönder"]',
        'button[aria-label="Send message"]',
        'button.send-button',
        'form button[type="submit"]',
      ],
      readAloudMethod: 'direct',
      readAloudSelectors: [
        'button[aria-label="Dinle"]',
        'button[aria-label="Listen"]',
        'button[aria-label*="Dinle" i]',
        'button[aria-label*="Listen" i]',
        'button[mattooltip*="Dinle" i]',
        'button[mattooltip*="Listen" i]',
      ],
      streamingIndicatorSelectors: [
        'button[aria-label="Durdur"]',
        'button[aria-label="Stop"]',
        'button[aria-label*="Yanıtı durdur" i]',
        'button[aria-label*="Stop response" i]',
      ],
    },
    aistudio: {
      editorSelectors: [
        'ms-prompt-box textarea',
        'textarea[aria-label*="prompt" i]',
        'textarea[aria-label*="Type something" i]',
        'textarea[aria-label*="istem" i]',
        'ms-autosize-textarea textarea',
        'textarea.textarea',
      ],
      sendSelectors: [
        'ms-run-button button',
        'button.ctrl-enter-submits',
        'button[aria-label="Run"]',
        'button[aria-label*="Run" i]',
        'button[aria-label*="Çalıştır" i]',
        'button.run-button',
      ],
    },
    grok: {
      editorSelectors: [
        'form div.tiptap.ProseMirror[contenteditable="true"]',
        'div.tiptap.ProseMirror[contenteditable="true"]',
        'div.ProseMirror[contenteditable="true"]',
        'form textarea',
      ],
      sendSelectors: [
        'button[data-testid="chat-submit"]',
        'button[type="submit"][aria-label]',
        'button[aria-label="Gönder"]',
        'button[aria-label="Send"]',
      ],
      readAloudMethod: 'direct',
      readAloudSelectors: [
        'button[aria-label*="Sesli oku" i]',
        'button[aria-label*="Read aloud" i]',
        'button[aria-label*="Dinle" i]',
        'button[aria-label*="Listen" i]',
      ],
      streamingIndicatorSelectors: [
        'button[aria-label*="Durdur" i]',
        'button[aria-label*="Stop" i]',
      ],
    },
    deepseek: {
      editorSelectors: [
        'textarea#chat-input',
        'textarea[placeholder]',
        'textarea',
      ],
      sendSelectors: [
        'div[role="button"][aria-label*="send" i]',
        'button[aria-label*="send" i]',
      ],
      sendViaEnter: true,
    },
    kimi: {
      editorSelectors: [
        'div.chat-input-editor[contenteditable="true"]',
        'div.chat-input-editor',
        'div[role="textbox"][contenteditable="true"]',
      ],
      sendSelectors: [
        'div.send-button-container',
        '.send-button',
      ],
    },
    minimax: {
      editorSelectors: [
        'div[data-testid="message-textarea"][contenteditable="true"]',
        'div.tiptap.ProseMirror[contenteditable="true"]',
        'div.tiptap-editor[contenteditable="true"]',
      ],
      sendSelectors: [
        '[data-testid="send-button"]',
        '#input-send-icon',
        'div[data-input-icon="true"]',
      ],
    },
  };

  // Used when a site changes its markup: any visible chat composer will do.
  const GENERIC_EDITOR_SELECTORS = [
    '[contenteditable="true"][role="textbox"]',
    '[data-lexical-editor="true"][contenteditable="true"]',
    'div.ProseMirror[contenteditable="true"]',
    'textarea:not([readonly]):not([disabled])',
    '[contenteditable="true"]',
  ];
  const GENERIC_SEND_SELECTORS = [
    'button[type="submit"]',
    'button[data-testid*="send" i]',
    '[role="button"][data-testid*="send" i]',
    'button[aria-label*="send" i]',
    'button[aria-label*="gönder" i]',
    '[role="button"][aria-label*="send" i]',
  ];

  const config = PLATFORM_CONFIG[platform] || PLATFORM_CONFIG.chatgpt;
  const EDITOR_TIMEOUT_MS = 20000;

  const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
  const expected = normalize(text);
  // A "Pasted text" chip previews the start of the prompt.
  const promptPreview = expected.slice(0, 24);

  async function waitFor<T>(check: () => T | null | undefined | false, timeoutMs: number, intervalMs = 100): Promise<T | null> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const value = check();
      if (value) return value;
      if (Date.now() >= deadline) return null;
      await sleep(intervalMs);
    }
  }

  function isVisible(el: Element): boolean {
    if (!(el as HTMLElement).isConnected || el.getClientRects().length === 0) return false;
    const style = getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none';
  }

  function queryVisible(root: ParentNode, selectors: string[], exclude?: Element): HTMLElement | null {
    for (const selector of selectors) {
      let matches: Element[];
      try {
        matches = Array.from(root.querySelectorAll(selector));
      } catch {
        continue;
      }
      const found = matches.find(el => el !== exclude && !(exclude && exclude.contains(el)) && isVisible(el));
      if (found) return found as HTMLElement;
    }
    return null;
  }

  function findEditor(): HTMLElement | null {
    return queryVisible(document, config.editorSelectors)
      || queryVisible(document, GENERIC_EDITOR_SELECTORS);
  }

  function isTextarea(el: HTMLElement): el is HTMLTextAreaElement {
    return el.tagName === 'TEXTAREA';
  }

  function readEditor(editor: HTMLElement): string {
    return isTextarea(editor) ? editor.value : (editor.innerText || editor.textContent || '');
  }

  function editorHasPrompt(editor: HTMLElement): boolean {
    return normalize(readEditor(editor)) === expected;
  }

  /** The chat composer: the form/fieldset around the editor, or a few ancestors up. */
  function composerOf(editor: HTMLElement): HTMLElement {
    const box = editor.closest('form') || editor.closest('fieldset');
    if (box) return box as HTMLElement;
    let node: HTMLElement = editor;
    for (let i = 0; i < 5 && node.parentElement && node.parentElement !== document.body; i++) {
      node = node.parentElement;
    }
    return node;
  }

  /** Composer text outside the editor itself, e.g. attachment chips. */
  function composerExtraText(editor: HTMLElement): string {
    const composer = composerOf(editor);
    const all = normalize(composer.innerText || composer.textContent || '');
    const own = normalize(readEditor(editor));
    return own ? all.replace(own, '') : all;
  }

  function countPreview(value: string): number {
    if (!promptPreview) return 0;
    return value.split(promptPreview).length - 1;
  }

  function selectEditorContents(editor: HTMLElement): void {
    editor.focus();
    if (isTextarea(editor)) {
      editor.select();
      return;
    }
    const selection = window.getSelection();
    selection?.selectAllChildren(editor);
  }

  async function clearContentEditable(editor: HTMLElement): Promise<void> {
    if (!normalize(readEditor(editor))) return;
    selectEditorContents(editor);
    await sleep(50);
    // Lexical/Slate handle beforeinput; ProseMirror picks up execCommand edits.
    editor.dispatchEvent(new InputEvent('beforeinput', {
      bubbles: true, cancelable: true, inputType: 'deleteContentBackward',
    }));
    if (await waitFor(() => !normalize(readEditor(editor)), 300)) return;
    selectEditorContents(editor);
    document.execCommand('delete', false);
    await waitFor(() => !normalize(readEditor(editor)), 300);
  }

  function fillTextarea(textarea: HTMLTextAreaElement): void {
    textarea.focus();
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    if (nativeSetter) nativeSetter.call(textarea, text);
    else textarea.value = text;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /**
   * Paste like a user would. Editors either insert the text inline or turn a
   * long paste into an attachment chip (ChatGPT, Claude); both are accepted.
   */
  async function fillContentEditable(editor: HTMLElement): Promise<'inline' | 'attachment' | null> {
    await clearContentEditable(editor);
    selectEditorContents(editor);
    await sleep(50);

    const extraBefore = composerExtraText(editor);
    const previewsBefore = countPreview(extraBefore);
    let consumed = false;
    const landed = (): 'inline' | 'attachment' | null => {
      if (!editor.isConnected) return null;
      if (editorHasPrompt(editor)) return 'inline';
      if (normalize(readEditor(editor))) return null;
      const extra = composerExtraText(editor);
      if (countPreview(extra) > previewsBefore) return 'attachment';
      // The editor took the paste but shows it as a chip without a text preview.
      if (consumed && extra !== extraBefore && extra.length > extraBefore.length) return 'attachment';
      return null;
    };

    const data = new DataTransfer();
    data.setData('text/plain', text);
    consumed = !editor.dispatchEvent(new ClipboardEvent('paste', {
      bubbles: true, cancelable: true, clipboardData: data,
    }));
    // Editors may commit the paste asynchronously; never insert twice.
    const result = await waitFor(landed, consumed ? 5000 : 1000);
    if (result) return result;
    if (normalize(readEditor(editor))) return null;

    selectEditorContents(editor);
    document.execCommand('insertText', false, text);
    return waitFor(landed, 4000);
  }

  function isDisabled(el: HTMLElement): boolean {
    const className = typeof el.className === 'string' ? el.className : '';
    return (el as HTMLButtonElement).disabled === true
      || el.getAttribute('aria-disabled') === 'true'
      || /(^|\s)(disabled|is-disabled|cursor-not-allowed)(\s|$)/.test(className);
  }

  function findSendButton(editor: HTMLElement): HTMLElement | null {
    // Nearest match to the editor wins, so unrelated "Send" buttons elsewhere
    // (sign-in forms, dialogs) are ignored. Generic selectors never search the whole page.
    let scope: HTMLElement | null = editor.parentElement;
    for (let depth = 0; scope && depth < 8; depth++, scope = scope.parentElement) {
      if (scope === document.body || scope === document.documentElement) break;
      const found = queryVisible(scope, config.sendSelectors, editor)
        || queryVisible(scope, GENERIC_SEND_SELECTORS, editor);
      if (found) return found;
    }
    return queryVisible(document, config.sendSelectors, editor);
  }

  function isStreaming(): boolean {
    return !!queryVisible(document, config.streamingIndicatorSelectors || []);
  }

  function pressEnter(editor: HTMLElement): void {
    editor.focus();
    const init: KeyboardEventInit = {
      key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true,
    } as KeyboardEventInit;
    editor.dispatchEvent(new KeyboardEvent('keydown', init));
    editor.dispatchEvent(new KeyboardEvent('keypress', init));
    editor.dispatchEvent(new KeyboardEvent('keyup', init));
  }

  /** Click send (or press Enter) and confirm the composer was submitted. */
  async function submit(editor: HTMLElement, mode: 'inline' | 'attachment'): Promise<boolean> {
    const startUrl = location.href;
    const previewsBefore = countPreview(composerExtraText(editor));
    const wasSent = () => {
      if (location.href !== startUrl || !editor.isConnected || isStreaming()) return true;
      if (mode === 'inline') return !normalize(readEditor(editor));
      return countPreview(composerExtraText(editor)) < previewsBefore;
    };

    const attempts: Array<() => boolean> = [];
    const clickSend = () => {
      const button = findSendButton(editor);
      if (!button || isDisabled(button)) return false;
      button.click();
      return true;
    };
    const enter = () => { pressEnter(editor); return true; };
    const submitForm = () => {
      const form = editor.closest('form');
      if (!form) return false;
      form.requestSubmit();
      return true;
    };
    if (config.sendViaEnter) attempts.push(enter, clickSend);
    else attempts.push(clickSend, enter);
    attempts.push(submitForm);

    // Uploading an attachment or syncing editor state can keep send disabled briefly.
    await waitFor(() => {
      const button = findSendButton(editor);
      return button && !isDisabled(button);
    }, config.sendViaEnter ? 1500 : 15000, 200);

    for (const attempt of attempts) {
      if (wasSent()) return true;
      let tried = false;
      try {
        tried = attempt();
      } catch {
        tried = false;
      }
      if (tried && await waitFor(wasSent, 4000, 150)) return true;
    }
    return wasSent();
  }

  /**
   * Wait for the AI to finish, then trigger Read Aloud.
   * - 'direct': click the read aloud button
   * - 'menu': open a "More actions" menu first, then click the menu item
   */
  function waitForResponseAndReadAloud(): void {
    const readAloudSelectors = config.readAloudSelectors || [];
    const readAloudMethod = config.readAloudMethod || 'direct';
    const menuSelectors = config.readAloudMenuSelectors || [];
    if (readAloudSelectors.length === 0) return;

    function findLastElement(selectors: string[]): HTMLElement | null {
      for (const sel of selectors) {
        const els = document.querySelectorAll(sel);
        if (els.length > 0) return els[els.length - 1] as HTMLElement;
      }
      return null;
    }

    function hover(el: Element | null): void {
      if (!el) return;
      el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    }

    function triggerReadAloud(): void {
      if (readAloudMethod === 'menu') {
        hover(document.querySelector('[data-message-author-role="assistant"]:last-of-type')
          || document.querySelector('[data-testid*="conversation-turn"]:last-of-type')
          || document.querySelector('article:last-of-type'));
        setTimeout(() => {
          const menuBtn = findLastElement(menuSelectors);
          if (!menuBtn) return;
          menuBtn.click();
          setTimeout(() => findLastElement(readAloudSelectors)?.click(), 600);
        }, 500);
      } else {
        hover(document.querySelector('.model-response-text:last-of-type')
          || document.querySelector('[data-message-id]:last-of-type')
          || document.querySelector('.response-container:last-of-type'));
        setTimeout(() => findLastElement(readAloudSelectors)?.click(), 500);
      }
    }

    let waitForStart = 0;
    const startCheck = setInterval(() => {
      waitForStart++;
      if (isStreaming()) {
        clearInterval(startCheck);
        pollForCompletion();
      } else if (waitForStart >= 15) {
        clearInterval(startCheck);
        setTimeout(triggerReadAloud, 2000);
      }
    }, 1000);

    function pollForCompletion(): void {
      let stableCount = 0;
      const completionCheck = setInterval(() => {
        if (!isStreaming()) {
          stableCount++;
          if (stableCount >= 2) {
            clearInterval(completionCheck);
            setTimeout(triggerReadAloud, 1500);
          }
        } else {
          stableCount = 0;
        }
      }, 1000);
      setTimeout(() => clearInterval(completionCheck), 300000);
    }
  }

  try {
    const editor = await waitFor(findEditor, EDITOR_TIMEOUT_MS, 250);
    if (!editor) {
      return { pasted: false, sent: false, error: 'Could not find the AI chat box. Sign in to the AI site and try again.' };
    }

    let mode: 'inline' | 'attachment' | null;
    if (isTextarea(editor)) {
      fillTextarea(editor);
      mode = await waitFor(() => (editorHasPrompt(editor) ? 'inline' as const : null), 1500);
    } else {
      mode = await fillContentEditable(editor);
    }
    if (!mode) {
      return { pasted: false, sent: false, error: 'The AI chat box did not accept the full prompt. Use the clipboard backup or try again.' };
    }

    if (!autoSend) return { pasted: true, sent: false, mode };

    const sent = await submit(editor, mode);
    if (sent && readAloud) setTimeout(waitForResponseAndReadAloud, 1000);
    return { pasted: true, sent, mode };
  } catch (error) {
    return {
      pasted: false,
      sent: false,
      error: error instanceof Error ? error.message : 'Could not paste into the AI page.',
    };
  }
}
