export type VoiceLang = 'hi' | 'en';
export type VoiceStatus =
  | 'idle'
  | 'starting'
  | 'listening'
  | 'restarting'
  | 'blocked'
  | 'unsupported'
  | 'paused'
  | 'error';

export interface VoiceStatusInfo {
  status: VoiceStatus;
  detail: string;
  attempt: number;
}

export interface VoiceTranscript {
  /** Best transcript, for on-device display only. Never store or sync it. */
  text: string;
  /** Every recognition alternative, best first, for matching only. */
  alternatives: string[];
  isFinal: boolean;
}

type StatusCallback = (info: VoiceStatusInfo) => void;
type TranscriptCallback = (transcript: VoiceTranscript) => void;

const DEVANAGARI_WORDS: Record<string, string> = {
  'सेफनेट': 'safenet',
  'सेफ': 'safe',
  'नेट': 'net',
  'मदद': 'madad',
  'मदत': 'madad',
  'बचाओ': 'bachao',
  'बचाव': 'bachao',
  'हेल्प': 'help',
  'हेल्पमी': 'help me',
  'मैं': 'main',
  'मै': 'main',
  'ठीक': 'theek',
  'हूं': 'hoon',
  'हूँ': 'hoon',
  'हु': 'hoon',
  'सुरक्षित': 'safe',
};

const WORD_ALIASES: Record<string, string> = {
  maddad: 'madad',
  madat: 'madad',
  madadh: 'madad',
  bachaao: 'bachao',
  bachav: 'bachao',
  bachaoo: 'bachao',
  halp: 'help',
  hellp: 'help',
  safenet: 'safenet',
  theek: 'theek',
  thik: 'theek',
  teek: 'theek',
  tik: 'theek',
  hoon: 'hoon',
  hun: 'hoon',
  hu: 'hoon',
  mein: 'main',
  mai: 'main',
};

/** Normalize Latin/Hinglish/Devanagari ASR output for comparison. */
export function normalizeTranscript(input: string): string {
  const lowered = input.normalize('NFKC').toLocaleLowerCase('en-IN');
  const words = lowered
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((word) => (DEVANAGARI_WORDS[word] || WORD_ALIASES[word] || word).split(' '));
  return words.join(' ').replace(/\bsafe net\b/g, 'safenet').trim();
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length];
}

function fuzzyWordMatch(heard: string, expected: string): boolean {
  if (heard === expected) return true;
  // Short words need exact matches ("help" must not match unrelated words).
  if (expected.length <= 4) return false;
  const allowed = expected.length >= 8 ? 2 : 1;
  return Math.abs(heard.length - expected.length) <= allowed
    && editDistance(heard, expected) <= allowed;
}

function phraseMatches(heardWords: string[], expectedWords: string[]): boolean {
  if (!expectedWords.length || heardWords.length < expectedWords.length) return false;
  for (let start = 0; start <= heardWords.length - expectedWords.length; start++) {
    if (expectedWords.every((word, offset) => fuzzyWordMatch(heardWords[start + offset], word))) {
      return true;
    }
  }
  return false;
}

const HELP_PHRASES = [
  'madad',
  'help',
  'help me',
  'please help',
  'bachao',
  'safenet madad',
  'safenet help',
  'emergency',
];

const SAFE_PHRASES = [
  'main theek hoon',
  'theek hoon',
  'i am safe',
  'i am fine',
  'i am okay',
  'i am ok',
  'safe',
];

function anyPhraseMatches(transcript: string, phrases: string[]): boolean {
  const heard = normalizeTranscript(transcript).split(' ').filter(Boolean);
  return phrases.some((phrase) => phraseMatches(heard, normalizeTranscript(phrase).split(' ')));
}

/** Configurable wake phrase, plus built-in help words so “help” alone works. */
export function matchesTriggerPhrase(transcript: string, configuredPhrase: string): boolean {
  const configured = configuredPhrase.trim();
  return (!!configured && anyPhraseMatches(transcript, [configured]))
    || anyPhraseMatches(transcript, HELP_PHRASES);
}

export function matchesHelpCall(transcript: string): boolean {
  return anyPhraseMatches(transcript, HELP_PHRASES);
}

export function matchesSafeAnswer(transcript: string, configuredSafeWord: string): boolean {
  const configured = configuredSafeWord.trim();
  return (!!configured && anyPhraseMatches(transcript, [configured]))
    || anyPhraseMatches(transcript, SAFE_PHRASES);
}

export function matchesAny(
  alternatives: string[],
  matcher: (transcript: string) => boolean,
): boolean {
  return alternatives.some(matcher);
}

/** Exponential restart delay, capped so recovery stays responsive. */
export function restartDelayForAttempt(attempt: number): number {
  const safeAttempt = Math.max(1, Math.min(6, Math.floor(attempt) || 1));
  return Math.min(8000, 400 * 2 ** (safeAttempt - 1));
}

export type RecognitionErrorAction = 'stop-blocked' | 'stop-unsupported' | 'restart';

export function recognitionErrorAction(error: string | undefined): RecognitionErrorAction {
  if (error === 'not-allowed' || error === 'service-not-allowed') return 'stop-blocked';
  if (error === 'language-not-supported') return 'stop-unsupported';
  return 'restart';
}

export function voiceStatusLabel(info: VoiceStatusInfo): string {
  switch (info.status) {
    case 'listening': return 'Listening now — say your phrase or “madad / help / bachao”.';
    case 'starting': return 'Starting microphone…';
    case 'restarting': return `Listening paused briefly — restarting automatically (try ${info.attempt}).`;
    case 'blocked': return 'Microphone blocked. Allow microphone for this site, then tap Enable microphone / Test voice.';
    case 'unsupported': return 'Voice recognition is not supported in this browser. Use Chrome on Android; tap buttons still work.';
    case 'paused': return 'Paused while SafeNet is hidden. A PWA cannot listen in the background or on the lock screen.';
    case 'error': return info.detail || 'Voice recognition hit an error and will restart.';
    default: return 'Voice listening is off.';
  }
}

export function speak(text: string, lang: VoiceLang, onEnd?: () => void): void {
  let finished = false;
  const finish = () => {
    if (!finished) {
      finished = true;
      onEnd?.();
    }
  };
  try {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
    utterance.rate = 0.95;
    const voice = speechSynthesis.getVoices()
      .find((candidate) => candidate.lang.startsWith(lang === 'hi' ? 'hi' : 'en'));
    if (voice) utterance.voice = voice;
    utterance.onend = finish;
    utterance.onerror = finish;
    speechSynthesis.cancel();
    speechSynthesis.speak(utterance);
    // Some Android voices never fire onend; never leave listening unstarted.
    window.setTimeout(finish, Math.max(3500, text.length * 90));
  } catch {
    finish();
  }
}

export const recognitionSupported = (): boolean => typeof window !== 'undefined'
  && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

export interface MicrophonePermissionResult {
  ok: boolean;
  state: 'granted' | 'denied' | 'unsupported' | 'insecure' | 'error';
  message: string;
}

export const MICROPHONE_BLOCKED_HELP =
  'Chrome on Android: tap the tune/lock icon beside the address → Permissions → Microphone → Allow. '
  + 'Installed SafeNet app: long-press the SafeNet icon → App info → Permissions → Microphone → Allow. '
  + 'Then return to SafeNet and tap Test voice.';

/**
 * Explicitly request microphone permission from a user tap. The stream is
 * stopped immediately; SpeechRecognition opens its own microphone session.
 */
export async function requestMicrophonePermission(): Promise<MicrophonePermissionResult> {
  if (typeof window === 'undefined' || !window.isSecureContext) {
    return {
      ok: false,
      state: 'insecure',
      message: 'Microphone needs the secure HTTPS SafeNet link (or localhost). Open the deployed https:// SafeNet address in Chrome.',
    };
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return {
      ok: false,
      state: 'unsupported',
      message: 'This browser cannot request the microphone. Open SafeNet in Chrome on Android.',
    };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    return { ok: true, state: 'granted', message: 'Microphone allowed. Tap Test voice and say “madad”.' };
  } catch (error: any) {
    const denied = error?.name === 'NotAllowedError' || error?.name === 'SecurityError';
    return {
      ok: false,
      state: denied ? 'denied' : 'error',
      message: denied
        ? `Microphone permission was denied or blocked. ${MICROPHONE_BLOCKED_HELP}`
        : 'Microphone could not be opened. Close other apps using the mic, then tap Enable microphone again.',
    };
  }
}

interface ListenOptions {
  lang: VoiceLang;
  onTranscript: TranscriptCallback;
  onStatus: StatusCallback;
  /** Stop after this long. Omit for continuous voice wake. */
  durationMs?: number;
  onTimeout?: () => void;
}

/**
 * Robust foreground recognition: continuous + interim results, up to five
 * alternatives, and automatic restart with backoff after silence/network/
 * browser session endings. Permission errors stop instead of looping.
 */
export function listenForVoice(options: ListenOptions): () => void {
  const Recognition = (window as any).SpeechRecognition
    || (window as any).webkitSpeechRecognition;
  if (!Recognition) {
    options.onStatus({ status: 'unsupported', detail: 'SpeechRecognition unavailable', attempt: 0 });
    return () => {};
  }
  if (!window.isSecureContext) {
    options.onStatus({
      status: 'blocked',
      detail: 'Microphone recognition needs HTTPS or localhost.',
      attempt: 0,
    });
    return () => {};
  }

  let stopped = false;
  let recognition: any = null;
  let restartTimer: number | undefined;
  let timeoutTimer: number | undefined;
  let attempt = 0;
  let lastError = '';

  const emit = (status: VoiceStatus, detail = '') => {
    if (!stopped) options.onStatus({ status, detail, attempt });
  };

  const clearRestart = () => {
    if (restartTimer !== undefined) window.clearTimeout(restartTimer);
    restartTimer = undefined;
  };

  const scheduleRestart = (detail: string) => {
    if (stopped || restartTimer !== undefined) return;
    attempt += 1;
    emit('restarting', detail);
    restartTimer = window.setTimeout(() => {
      restartTimer = undefined;
      start();
    }, restartDelayForAttempt(attempt));
  };

  const start = () => {
    if (stopped || recognition) return;
    if (document.hidden) {
      emit('paused');
      return;
    }
    clearRestart();
    const current = new Recognition();
    recognition = current;
    current.lang = options.lang === 'hi' ? 'hi-IN' : 'en-IN';
    current.continuous = true;
    current.interimResults = true;
    current.maxAlternatives = 5;

    current.onstart = () => emit('listening');
    current.onresult = (event: any) => {
      attempt = 0;
      lastError = '';
      const alternatives: string[] = [];
      let isFinal = false;
      const firstIndex = typeof event.resultIndex === 'number' ? event.resultIndex : 0;
      for (let i = firstIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) isFinal = true;
        for (let j = 0; j < result.length; j++) {
          const transcript = String(result[j]?.transcript || '').trim();
          if (transcript && !alternatives.includes(transcript)) alternatives.push(transcript);
        }
      }
      if (alternatives.length) {
        options.onTranscript({ text: alternatives[0], alternatives, isFinal });
      }
      emit('listening');
    };
    current.onerror = (event: any) => {
      lastError = String(event?.error || 'unknown');
      const action = recognitionErrorAction(lastError);
      if (action === 'stop-blocked') {
        stopped = true;
        options.onStatus({
          status: 'blocked',
          detail: MICROPHONE_BLOCKED_HELP,
          attempt,
        });
      } else if (action === 'stop-unsupported') {
        stopped = true;
        options.onStatus({
          status: 'unsupported',
          detail: 'Selected voice language is not supported on this phone. Try the other language toggle.',
          attempt,
        });
      }
      // Restartable errors are handled in onend, which Chrome fires next.
    };
    current.onend = () => {
      if (recognition === current) recognition = null;
      if (stopped) return;
      if (document.hidden) {
        emit('paused');
        return;
      }
      scheduleRestart(lastError ? `Recognition ended (${lastError}); restarting.` : 'Recognition session ended; restarting.');
    };

    emit(attempt ? 'restarting' : 'starting');
    try {
      current.start();
    } catch {
      if (recognition === current) recognition = null;
      scheduleRestart('Recognition could not start yet; retrying.');
    }
  };

  const onVisibility = () => {
    if (stopped) return;
    if (document.hidden) {
      clearRestart();
      emit('paused');
      try { recognition?.stop(); } catch { /* already stopped */ }
    } else if (!recognition) {
      attempt = 0;
      start();
    }
  };

  document.addEventListener('visibilitychange', onVisibility);
  if (options.durationMs && options.durationMs > 0) {
    timeoutTimer = window.setTimeout(() => {
      if (stopped) return;
      stop();
      options.onTimeout?.();
    }, options.durationMs);
  }
  start();

  function stop() {
    if (stopped) return;
    stopped = true;
    clearRestart();
    if (timeoutTimer !== undefined) window.clearTimeout(timeoutTimer);
    document.removeEventListener('visibilitychange', onVisibility);
    try { recognition?.abort(); } catch { /* already stopped */ }
    recognition = null;
  }

  return stop;
}

/** Backward-compatible continuous wake wrapper. */
export function listenContinuous(
  lang: VoiceLang,
  onText: (text: string, alternatives: string[]) => void,
  onStatus: (status: VoiceStatus, info: VoiceStatusInfo) => void,
): () => void {
  return listenForVoice({
    lang,
    onTranscript: ({ text, alternatives }) => onText(text, alternatives),
    onStatus: (info) => onStatus(info.status, info),
  });
}

/**
 * Time-boxed robust listening for Guardian Call / Test voice. Despite the
 * historical name this is continuous within the window and auto-restarts.
 */
export function listenOnce(
  lang: VoiceLang,
  onText: (text: string, alternatives: string[]) => void,
  onEnd: () => void,
  durationMs = 20000,
  onStatus?: StatusCallback,
): () => void {
  return listenForVoice({
    lang,
    durationMs,
    onTranscript: ({ text, alternatives }) => onText(text, alternatives),
    onStatus: onStatus || (() => {}),
    onTimeout: onEnd,
  });
}
