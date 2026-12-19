describe('Worker to AI editor delivery', () => {
  let listener: Function;
  let executeScript: jest.Mock;
  beforeEach(async () => {
    jest.resetModules();
    // jsdom has no layout; report every element as rendered.
    jest.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
    document.body.innerHTML = '<form><textarea aria-label="Enter a prompt"></textarea><button type="button" aria-label="Run">Run</button></form>';
    executeScript = jest.fn(async ({ func, args }) => [{ result: await func(...args) }]);
    (globalThis as any).chrome = {
      runtime: {
        onMessage: { addListener: (callback: Function) => { listener = callback; } },
        onInstalled: { addListener: jest.fn() },
      },
      tabs: {
        create: jest.fn().mockResolvedValue({ id: 7 }),
        get: jest.fn().mockResolvedValue({ id: 7, status: 'complete' }),
        onUpdated: { addListener: jest.fn(), removeListener: jest.fn() },
        onRemoved: { addListener: jest.fn(), removeListener: jest.fn() },
      },
      scripting: { executeScript },
    };
    await import('./serviceWorker');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  const prompt = 'Video title\nFull transcript\nSummary instructions';
  const request = (autoSend = false) => new Promise<any>(resolve => listener({
    action: 'openTabAndPaste', url: 'https://aistudio.google.com/',
    data: { promptText: prompt, platform: 'aistudio', autoSend },
  }, {}, resolve));

  it('pastes the entire prompt and never sends when auto-send is off', async () => {
    const clicked = jest.fn();
    document.querySelector('button')!.addEventListener('click', clicked);
    await expect(request()).resolves.toEqual({ success: true, data: { sent: false, mode: 'inline' } });
    expect(document.querySelector('textarea')!.value).toBe(prompt);
    expect(clicked).not.toHaveBeenCalled();
  });

  it('pastes and sends when auto-send is on', async () => {
    const textarea = document.querySelector('textarea')!;
    document.querySelector('button')!.addEventListener('click', () => { textarea.value = ''; });
    await expect(request(true)).resolves.toEqual({ success: true, data: { sent: true, mode: 'inline' } });
  });

  it('reports a pasted prompt that could not be sent', async () => {
    jest.useFakeTimers();
    document.querySelector('button')!.setAttribute('disabled', '');
    document.querySelector('form')!.addEventListener('submit', event => event.preventDefault());
    const pending = request(true);
    await jest.advanceTimersByTimeAsync(40000);
    await expect(pending).resolves.toEqual({ success: false, error: expect.stringContaining('could not be sent') });
  });

  it('returns injection errors to the caller', async () => {
    executeScript.mockRejectedValue(new Error('Cannot access this page'));
    await expect(request()).resolves.toEqual({ success: false, error: 'Cannot access this page' });
  });

  it('returns the page-side error when the chat box is missing', async () => {
    executeScript.mockResolvedValue([{ result: { pasted: false, sent: false, error: 'Could not find the AI chat box.' } }]);
    await expect(request()).resolves.toEqual({ success: false, error: 'Could not find the AI chat box.' });
  });

  it('does not claim success when the editor is missing', async () => {
    jest.useFakeTimers();
    executeScript.mockResolvedValue([{ result: undefined }]);
    const pending = request();
    await jest.advanceTimersByTimeAsync(9000);
    await expect(pending).resolves.toEqual({ success: false, error: expect.stringContaining('Could not confirm') });
  });

  it('accepts a missing acknowledgement when the prompt is actually in the editor', async () => {
    executeScript.mockResolvedValueOnce([{ result: undefined }]).mockResolvedValueOnce([{ result: true }]);
    await expect(request()).resolves.toEqual({ success: true, data: { sent: false, mode: undefined } });
    expect(executeScript).toHaveBeenCalledTimes(2);
  });

  it('does not claim success when editor input is rejected', async () => {
    document.querySelector('textarea')!.addEventListener('input', event => {
      (event.target as HTMLTextAreaElement).value = '';
    });
    await expect(request()).resolves.toEqual({ success: false, error: expect.stringContaining('did not accept') });
  });
});
