import { pasteIntoAIPlatform } from './aiPaste';

// jsdom has no clipboard events or DataTransfer; give the paste path what a browser would.
class TestDataTransfer {
  private store = new Map<string, string>();
  setData(type: string, value: string) { this.store.set(type, value); }
  getData(type: string) { return this.store.get(type) ?? ''; }
}
class TestClipboardEvent extends Event {
  clipboardData: TestDataTransfer | null;
  constructor(type: string, init: EventInit & { clipboardData?: TestDataTransfer }) {
    super(type, init);
    this.clipboardData = init.clipboardData ?? null;
  }
}

const PROMPT = 'Task: Summarize the following content in 5-10 bullet points.\n\nVideo Title: Demo\n\n[00:01] first line\n[00:05] second line';
const flat = (value: string) => value.replace(/\s+/g, ' ').trim();

function editor(): HTMLElement {
  return document.querySelector('[contenteditable="true"]') as HTMLElement;
}

/** A framework editor that inserts pasted text itself (Lexical, ProseMirror). */
function acceptInlinePaste(el: HTMLElement): void {
  el.addEventListener('paste', event => {
    event.preventDefault();
    el.textContent = (event as unknown as TestClipboardEvent).clipboardData!.getData('text/plain');
  });
}

beforeEach(() => {
  (globalThis as any).DataTransfer = TestDataTransfer;
  (globalThis as any).ClipboardEvent = TestClipboardEvent;
  (document as any).execCommand = jest.fn(() => false);
  jest.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
  history.replaceState({}, '', '/app');
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  document.body.innerHTML = '';
});

describe('pasteIntoAIPlatform', () => {
  it('pastes into the current Gemini composer and leaves it unsent when auto-send is off', async () => {
    document.body.innerHTML = `
      <form>
        <div data-test-id="prompt-input" contenteditable="true" role="textbox" data-lexical-editor="true"></div>
        <button type="submit" aria-label="Mesaj gönder"></button>
      </form>`;
    acceptInlinePaste(editor());
    const clicked = jest.fn();
    document.querySelector('button')!.addEventListener('click', clicked);

    await expect(pasteIntoAIPlatform(PROMPT, false, false, 'gemini'))
      .resolves.toEqual({ pasted: true, sent: false, mode: 'inline' });
    expect(flat(editor().textContent!)).toBe(flat(PROMPT));
    expect(clicked).not.toHaveBeenCalled();
  });

  it('pastes and presses send on Gemini when auto-send is on', async () => {
    document.body.innerHTML = `
      <form>
        <div data-test-id="prompt-input" contenteditable="true" role="textbox"></div>
        <button type="submit" aria-label="Mesaj gönder"></button>
      </form>`;
    acceptInlinePaste(editor());
    document.querySelector('form')!.addEventListener('submit', event => {
      event.preventDefault();
      editor().textContent = '';
    });

    await expect(pasteIntoAIPlatform(PROMPT, true, false, 'gemini'))
      .resolves.toEqual({ pasted: true, sent: true, mode: 'inline' });
  });

  it('accepts a long paste that the site turns into an attachment and sends it', async () => {
    document.body.innerHTML = `
      <form>
        <div class="chips"></div>
        <div class="ProseMirror" contenteditable="true" role="textbox"></div>
        <button type="button" aria-label="Send"></button>
      </form>`;
    const chips = document.querySelector('.chips')!;
    editor().addEventListener('paste', event => {
      event.preventDefault();
      chips.innerHTML = `<span>Pasted text</span><span>${PROMPT.slice(0, 70)}</span>`;
    });
    document.querySelector('button')!.addEventListener('click', () => { chips.innerHTML = ''; });

    await expect(pasteIntoAIPlatform(PROMPT, true, false, 'chatgpt'))
      .resolves.toEqual({ pasted: true, sent: true, mode: 'attachment' });
  });

  it('clears a restored draft before pasting', async () => {
    document.body.innerHTML = `
      <fieldset>
        <div data-testid="chat-input" class="ProseMirror" contenteditable="true">old draft</div>
        <button type="button" data-testid="chat-input-send" aria-label="Send message"></button>
      </fieldset>`;
    acceptInlinePaste(editor());
    editor().addEventListener('beforeinput', event => {
      if ((event as InputEvent).inputType === 'deleteContentBackward') {
        event.preventDefault();
        editor().textContent = '';
      }
    });

    await expect(pasteIntoAIPlatform(PROMPT, false, false, 'claude'))
      .resolves.toEqual({ pasted: true, sent: false, mode: 'inline' });
    expect(flat(editor().textContent!)).toBe(flat(PROMPT));
  });

  it('waits for a disabled send button to become enabled', async () => {
    document.body.innerHTML = `
      <form>
        <div class="tiptap ProseMirror" contenteditable="true"></div>
        <button type="button" data-testid="chat-submit" aria-label="Send" disabled></button>
      </form>`;
    acceptInlinePaste(editor());
    const button = document.querySelector('button')!;
    button.addEventListener('click', () => { editor().textContent = ''; });
    setTimeout(() => button.removeAttribute('disabled'), 600);

    await expect(pasteIntoAIPlatform(PROMPT, true, false, 'grok'))
      .resolves.toEqual({ pasted: true, sent: true, mode: 'inline' });
  });

  it('presses Enter when the site has no recognisable send button', async () => {
    jest.useFakeTimers();
    document.body.innerHTML = `
      <div><div><div class="chat-input-editor" contenteditable="true" role="textbox"></div></div></div>
      <form class="phone-form"><button type="button" aria-label="Send code"></button></form>`;
    acceptInlinePaste(editor());
    const unrelated = jest.fn();
    document.querySelector('.phone-form button')!.addEventListener('click', unrelated);
    editor().addEventListener('keydown', event => {
      if ((event as KeyboardEvent).key === 'Enter') editor().textContent = '';
    });

    const pending = pasteIntoAIPlatform(PROMPT, true, false, 'kimi');
    await jest.advanceTimersByTimeAsync(30000);
    await expect(pending).resolves.toEqual({ pasted: true, sent: true, mode: 'inline' });
    expect(unrelated).not.toHaveBeenCalled();
  });

  it('uses Enter first on sites that send with Enter', async () => {
    document.body.innerHTML = '<div><textarea id="chat-input"></textarea></div>';
    const textarea = document.querySelector('textarea')!;
    textarea.addEventListener('keydown', event => {
      if ((event as KeyboardEvent).key === 'Enter') textarea.value = '';
    });

    await expect(pasteIntoAIPlatform(PROMPT, true, false, 'deepseek'))
      .resolves.toEqual({ pasted: true, sent: true, mode: 'inline' });
  });

  it('falls back to generic selectors when a site renames its composer', async () => {
    document.body.innerHTML = `
      <form>
        <div class="brand-new-editor" contenteditable="true" role="textbox"></div>
        <button type="submit" aria-label="Submit"></button>
      </form>`;
    acceptInlinePaste(editor());

    await expect(pasteIntoAIPlatform(PROMPT, false, false, 'gemini'))
      .resolves.toEqual({ pasted: true, sent: false, mode: 'inline' });
  });

  it('ignores hidden editors', async () => {
    document.body.innerHTML = `
      <textarea id="static-composer-input" class="hidden"></textarea>
      <fieldset><div data-testid="chat-input" class="ProseMirror" contenteditable="true"></div></fieldset>`;
    const hidden = document.querySelector('textarea')!;
    jest.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
      return (this === hidden ? [] : [{}]) as unknown as DOMRectList;
    });
    acceptInlinePaste(editor());

    // DeepSeek looks for a textarea first; the hidden one must be skipped.
    await expect(pasteIntoAIPlatform(PROMPT, false, false, 'deepseek'))
      .resolves.toEqual({ pasted: true, sent: false, mode: 'inline' });
    expect(hidden.value).toBe('');
    expect(flat(editor().textContent!)).toBe(flat(PROMPT));
  });

  it('reports a missing chat box instead of hanging', async () => {
    jest.useFakeTimers();
    document.body.innerHTML = '<main>Sign in to continue</main>';
    const pending = pasteIntoAIPlatform(PROMPT, true, false, 'gemini');
    await jest.advanceTimersByTimeAsync(21000);
    await expect(pending).resolves.toEqual({
      pasted: false, sent: false, error: expect.stringContaining('Could not find the AI chat box'),
    });
  });

  it('reports an editor that drops part of the prompt', async () => {
    jest.useFakeTimers();
    document.body.innerHTML = '<form><div contenteditable="true" role="textbox"></div></form>';
    editor().addEventListener('paste', event => {
      event.preventDefault();
      editor().textContent = PROMPT.slice(0, 20);
    });

    const pending = pasteIntoAIPlatform(PROMPT, true, false, 'gemini');
    await jest.advanceTimersByTimeAsync(10000);
    await expect(pending).resolves.toEqual({
      pasted: false, sent: false, error: expect.stringContaining('did not accept the full prompt'),
    });
  });
});
