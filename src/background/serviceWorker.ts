/**
 * Background Service Worker
 * Handles message passing between popup/content scripts and caption extraction.
 *
 * Strategy: Extract captions entirely in MAIN world (page context) where
 * YouTube's cookies, session, and PO tokens are available.
 * Service worker only orchestrates the executeScript call.
 */

import { waitForTabReady } from './tabReady';
import { verifyPromptInTab } from './promptVerification';
import { DeliveryOutcome, pasteIntoAIPlatform } from './aiPaste';

interface MessagePayload {
  action: string;
  videoId?: string;
  url?: string;
  timestamp?: string;
  data?: any;
}

interface MessageResponse {
  success: boolean;
  data?: any;
  error?: string;
}

chrome.runtime.onMessage.addListener(
  (
    message: MessagePayload,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: MessageResponse) => void
  ): boolean => {
    try {
      switch (message.action) {
        case 'contentScriptReady':
        case 'buttonClicked':
          sendResponse({ success: true });
          break;

        case 'ping':
          sendResponse({ success: true, data: 'pong' });
          break;

        case 'extractCaptions':
          handleExtractCaptions(message, sender, sendResponse);
          break;

        case 'openTab':
          if (message.url) {
            chrome.tabs.create({ url: message.url });
          }
          sendResponse({ success: true });
          break;

        case 'openTabAndPaste':
          handleOpenTabAndPaste(message, sendResponse);
          break;

        default:
          sendResponse({ success: false, error: `Unknown action: ${message.action}` });
      }
    } catch (error) {
      sendResponse({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }

    return true;
  }
);

/**
 * Runs entirely in MAIN world (page context).
 * Has access to YouTube's player, cookies, session — everything needed
 * to fetch captions with proper authentication (including PO tokens).
 *
 * Three-tier approach:
 * 1. Direct fetch from page context (same-origin, with cookies)
 * 2. Intercept player's own caption request (has PO token in URL)
 * 3. Scrape transcript panel DOM (last resort)
 */
async function extractCaptionsInPageContext(preferredLang: string): Promise<any> {
  try {
    const player = document.getElementById('movie_player') as any;
    const playerResponse =
      (typeof player?.getPlayerResponse === 'function' ? player.getPlayerResponse() : null)
      || (window as any).ytInitialPlayerResponse;

    if (!playerResponse) {
      return { error: 'Player verisi bulunamadı. Sayfayı yenilemeyi dene.' };
    }

    const videoId = playerResponse?.videoDetails?.videoId || '';
    const videoTitle = playerResponse?.videoDetails?.title || 'Unknown Title';

    if (!videoId) {
      return { error: 'Video ID belirlenemedi' };
    }

    const trackList = playerResponse?.captions?.playerCaptionsTracklistRenderer;
    if (!trackList?.captionTracks || trackList.captionTracks.length === 0) {
      return { error: 'Bu videoda altyazı bulunmuyor' };
    }

    const tracks = trackList.captionTracks as any[];

    const preferredTrack =
      tracks.find((t: any) => t.languageCode === preferredLang && t.kind !== 'asr')
      || tracks.find((t: any) => t.languageCode === preferredLang)
      || tracks.find((t: any) => t.languageCode === 'tr')
      || tracks.find((t: any) => t.languageCode === 'en' && t.kind !== 'asr')
      || tracks.find((t: any) => t.languageCode === 'en')
      || tracks[0];

    if (!preferredTrack?.baseUrl) {
      return { error: 'Altyazı URL bulunamadı' };
    }

    // Helper: format milliseconds to [MM:SS] timestamp
    function formatTimestamp(ms: number): string {
      const totalSec = Math.floor(ms / 1000);
      const min = Math.floor(totalSec / 60);
      const sec = totalSec % 60;
      return `[${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}]`;
    }

    // Helper: parse caption data (JSON3 or XML) with timestamps
    function parseCaptions(text: string): string | null {
      // Try JSON3 format
      try {
        const data = JSON.parse(text);
        if (data?.events?.length > 0) {
          const lines: string[] = [];
          for (const event of data.events) {
            if (!event.segs) continue;
            const t = event.segs.map((s: any) => s.utf8 || '').join('');
            const cleaned = t.replace(/\n/g, ' ').trim();
            if (cleaned) {
              const ts = typeof event.tStartMs === 'number' ? formatTimestamp(event.tStartMs) : '';
              lines.push(ts ? `${ts} ${cleaned}` : cleaned);
            }
          }
          if (lines.length > 0) return lines.join('\n');
        }
      } catch {}

      // Try XML format
      if (text.includes('<text')) {
        const textRegex = /<text\s+start="([^"]*)"[^>]*>([\s\S]*?)<\/text>/g;
        const lines: string[] = [];
        let match;
        while ((match = textRegex.exec(text)) !== null) {
          const startSec = parseFloat(match[1]);
          const decoded = match[2]
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&#39;/g, "'")
            .replace(/&quot;/g, '"')
            .replace(/\n/g, ' ')
            .trim();
          if (decoded) {
            const ts = !isNaN(startSec) ? formatTimestamp(startSec * 1000) : '';
            lines.push(ts ? `${ts} ${decoded}` : decoded);
          }
        }
        if (lines.length > 0) return lines.join('\n');

        // Fallback: XML without start attribute
        const fallbackRegex = /<text[^>]*>([\s\S]*?)<\/text>/g;
        const fallbackLines: string[] = [];
        let fm;
        while ((fm = fallbackRegex.exec(text)) !== null) {
          const decoded = fm[1]
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&#39;/g, "'")
            .replace(/&quot;/g, '"')
            .replace(/\n/g, ' ')
            .trim();
          if (decoded) fallbackLines.push(decoded);
        }
        if (fallbackLines.length > 0) return fallbackLines.join('\n');
      }

      return null;
    }

    function makeResult(transcript: string, lang: string, kind: string, method: string) {
      return {
        videoId,
        videoTitle,
        language: lang,
        transcript,
        trackKind: kind === 'asr' ? 'asr' : 'manual',
        method,
      };
    }

    // ── TIER 1: Direct fetch from page context ──
    async function tryDirectFetch(trackUrl: string): Promise<string | null> {
      try {
        const jsonUrl = trackUrl + (trackUrl.includes('fmt=') ? '' : '&fmt=json3');
        const resp = await fetch(jsonUrl, { credentials: 'include' });
        if (resp.ok) {
          const text = await resp.text();
          if (text.length > 0) {
            return parseCaptions(text);
          }
        }
      } catch {}

      // Try default XML format
      try {
        const resp = await fetch(trackUrl, { credentials: 'include' });
        if (resp.ok) {
          const text = await resp.text();
          if (text.length > 0) {
            return parseCaptions(text);
          }
        }
      } catch {}

      return null;
    }

    // Try preferred track first
    let transcript = await tryDirectFetch(preferredTrack.baseUrl);
    if (transcript) {
      return makeResult(transcript, preferredTrack.languageCode, preferredTrack.kind || '', 'direct-fetch');
    }

    // Try other tracks
    for (const track of tracks) {
      if (track.baseUrl === preferredTrack.baseUrl) continue;
      transcript = await tryDirectFetch(track.baseUrl);
      if (transcript) {
        return makeResult(transcript, track.languageCode, track.kind || '', 'direct-fetch');
      }
    }

    // ── TIER 2: Intercept player's own caption request ──
    const interceptResult = await new Promise<any>((resolve) => {
      let captured = false;

      const origXhrOpen = XMLHttpRequest.prototype.open;
      const origXhrSend = XMLHttpRequest.prototype.send;
      const origFetch = window.fetch;

      function cleanup() {
        XMLHttpRequest.prototype.open = origXhrOpen;
        XMLHttpRequest.prototype.send = origXhrSend;
        window.fetch = origFetch;
      }

      function finish(result: any) {
        if (captured) return;
        captured = true;
        cleanup();
        resolve(result);
      }

      // Hook XMLHttpRequest
      XMLHttpRequest.prototype.open = function (method: string, url: string | URL, ...rest: any[]) {
        const urlStr = typeof url === 'string' ? url : url.toString();
        (this as any).__isCaptionReq = urlStr.includes('timedtext');
        return origXhrOpen.apply(this, [method, url, ...rest] as any);
      };

      XMLHttpRequest.prototype.send = function (...args: any[]) {
        if ((this as any).__isCaptionReq) {
          this.addEventListener('load', function () {
            if (captured) return;
            const text = this.responseText;
            if (text && text.length > 0) {
              const t = parseCaptions(text);
              if (t) {
                finish(makeResult(t, preferredTrack.languageCode, preferredTrack.kind || '', 'player-intercept-xhr'));
              }
            }
          });
        }
        return origXhrSend.apply(this, args as any);
      };

      // Hook fetch
      window.fetch = async function (...args: any[]) {
        const url = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
        const response = await origFetch.apply(this, args as any);
        if (typeof url === 'string' && url.includes('timedtext') && !captured) {
          try {
            const clone = response.clone();
            const text = await clone.text();
            if (text && text.length > 0) {
              const t = parseCaptions(text);
              if (t) {
                finish(makeResult(t, preferredTrack.languageCode, preferredTrack.kind || '', 'player-intercept-fetch'));
              }
            }
          } catch {}
        }
        return response;
      };

      // Trigger caption loading via player API
      try {
        if (player && typeof player.loadModule === 'function') {
          player.loadModule('captions');
        }
        setTimeout(() => {
          try {
            if (player && typeof player.setOption === 'function') {
              player.setOption('captions', 'track', {});
              setTimeout(() => {
                player.setOption('captions', 'track', {
                  languageCode: preferredTrack.languageCode,
                  kind: preferredTrack.kind || '',
                });
              }, 200);
            }
          } catch {}
        }, 300);
      } catch {}

      // Timeout after 6 seconds
      setTimeout(() => finish(null), 6000);
    });

    if (interceptResult) {
      return interceptResult;
    }

    // ── TIER 3: Scrape transcript panel DOM ──
    const transcriptResult = await new Promise<any>((resolve) => {
      try {
        const menuBtn = document.querySelector(
          'ytd-video-description-transcript-section-renderer button, ' +
          '#description-inline-expander ytd-structured-description-content-renderer button[aria-label*="transcript" i], ' +
          'button[aria-label*="transcript" i]'
        ) as HTMLElement | null;

        if (!menuBtn) {
          const moreBtn = document.querySelector(
            'ytd-menu-renderer.ytd-watch-metadata yt-button-shape button, ' +
            '#actions ytd-menu-renderer yt-icon-button'
          ) as HTMLElement | null;

          if (moreBtn) {
            moreBtn.click();
            setTimeout(() => {
              const transcriptItem = document.querySelector(
                'ytd-menu-service-item-renderer:last-child, ' +
                'tp-yt-paper-listbox ytd-menu-service-item-renderer'
              ) as HTMLElement | null;
              if (transcriptItem) {
                transcriptItem.click();
              }
            }, 500);
          }
        } else {
          menuBtn.click();
        }

        let attempts = 0;
        const maxAttempts = 20;
        const checkInterval = setInterval(() => {
          attempts++;
          const segments = document.querySelectorAll(
            'ytd-transcript-segment-renderer .segment-text, ' +
            'ytd-transcript-segment-renderer yt-formatted-string.segment-text'
          );

          if (segments.length > 0) {
            clearInterval(checkInterval);
            const lines: string[] = [];
            segments.forEach((seg) => {
              const text = (seg.textContent || '').trim();
              if (text) lines.push(text);
            });

            if (lines.length > 0) {
              const closeBtn = document.querySelector(
                'ytd-engagement-panel-section-list-renderer[visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED"] #visibility-button button'
              ) as HTMLElement | null;
              if (closeBtn) closeBtn.click();

              resolve(makeResult(lines.join(' '), preferredTrack.languageCode, preferredTrack.kind || '', 'transcript-dom'));
            } else {
              resolve(null);
            }
          } else if (attempts >= maxAttempts) {
            clearInterval(checkInterval);
            resolve(null);
          }
        }, 500);
      } catch {
        resolve(null);
      }
    });

    if (transcriptResult) {
      return transcriptResult;
    }

    return { error: `Altyazı metni alınamadı. ${tracks.length} track denendi, tüm yöntemler başarısız.` };
  } catch (err: any) {
    return { error: `Hata: ${err?.message || err}` };
  }
}

/**
 * Handle extractCaptions: run everything in page context via executeScript.
 */
async function handleExtractCaptions(
  message: MessagePayload,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response: MessageResponse) => void
): Promise<void> {
  const preferredLang = message.data?.preferredLang || 'tr';
  let tabId = sender.tab?.id;

  // If message comes from popup (not a tab), find the active YouTube tab
  if (!tabId) {
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      tabId = tabs[0]?.id;
    } catch {}
  }

  if (!tabId) {
    sendResponse({ success: false, error: 'Tab belirlenemedi' });
    return;
  }

  try {
    const scriptResults = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      args: [preferredLang],
      func: extractCaptionsInPageContext,
    });

    const result = scriptResults?.[0]?.result;
    if (!result) {
      sendResponse({ success: false, error: 'Sayfa script çalıştırılamadı' });
      return;
    }

    if (message.videoId && result.videoId && message.videoId !== result.videoId) {
      sendResponse({ success: false, error: 'The video changed. Please try again.' });
    } else if (result.error) {
      sendResponse({ success: false, error: result.error });
    } else {
      sendResponse({ success: true, data: result });
    }
  } catch (error) {
    sendResponse({
      success: false,
      error: error instanceof Error ? error.message : 'Beklenmeyen hata',
    });
  }
}

/**
 * Open the AI platform tab, wait for it to load, paste the prompt and,
 * when auto-send is on, submit it.
 */
async function handleOpenTabAndPaste(
  message: MessagePayload,
  sendResponse: (response: MessageResponse) => void
): Promise<void> {
  const url = message.url || 'https://chatgpt.com';
  const promptText = message.data?.promptText || '';
  const autoSend = message.data?.autoSend === true;
  const readAloud = message.data?.readAloud === true;
  const platform = message.data?.platform || 'chatgpt';
  // Delivery can outlast the worker's idle timeout while the page uploads a long paste.
  const keepAlive = setInterval(() => { chrome.runtime.getPlatformInfo?.().catch(() => {}); }, 20000);

  try {
    if (!promptText) throw new Error('The prompt is empty.');
    const tab = await chrome.tabs.create({ url });
    if (tab.id === undefined) throw new Error('Could not open the AI tab.');
    await waitForTabReady(tab.id);
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      args: [promptText, autoSend, readAloud, platform],
      func: pasteIntoAIPlatform,
    });
    const outcome = results.map(result => result.result as DeliveryOutcome | undefined).find(Boolean);
    if (outcome?.error) throw new Error(outcome.error);
    if (!outcome?.pasted && !await verifyPromptInTab(tab.id, promptText)) {
      throw new Error('Could not confirm the prompt in the AI editor. Sign in and use the clipboard backup if needed.');
    }
    if (autoSend && outcome?.pasted && !outcome.sent) {
      throw new Error('The prompt was pasted but could not be sent. Press Enter in the AI tab.');
    }
    sendResponse({ success: true, data: { sent: outcome?.sent === true, mode: outcome?.mode } });
  } catch (error) {
    sendResponse({ success: false, error: error instanceof Error ? error.message : 'Could not paste into the AI page.' });
  } finally {
    clearInterval(keepAlive);
  }
}

chrome.runtime.onInstalled.addListener(() => {});
