import { extensionRequest } from './extensionRequest';

// Opening the AI tab, waiting for a long paste to upload and sending can take a while.
const DELIVERY_TIMEOUT_MS = 120000;

export async function deliverPrompt(url: string, data: {
  promptText: string; autoSend: boolean; readAloud: boolean; platform: string;
}): Promise<boolean> {
  let copied = false;
  try {
    await navigator.clipboard.writeText(data.promptText);
    copied = true;
  } catch {
    // Clipboard is a convenience; direct tab injection does not depend on it.
  }
  await extensionRequest({ action: 'openTabAndPaste', url, data }, DELIVERY_TIMEOUT_MS);
  return copied;
}
