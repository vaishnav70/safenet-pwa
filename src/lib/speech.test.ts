import { describe, expect, it } from 'vitest';
import {
  matchesAny,
  matchesHelpCall,
  matchesSafeAnswer,
  matchesTriggerPhrase,
  normalizeTranscript,
  recognitionErrorAction,
  restartDelayForAttempt,
  voiceStatusLabel,
} from './speech';

describe('voice transcript normalization and fuzzy matching', () => {
  it('normalizes Hinglish, punctuation and Devanagari help words', () => {
    expect(normalizeTranscript('Safe Net, MADAD!')).toBe('safenet madad');
    expect(normalizeTranscript('सेफनेट मदद')).toBe('safenet madad');
    expect(normalizeTranscript('मैं ठीक हूँ')).toBe('main theek hoon');
  });

  it('matches configured phrase despite small ASR errors', () => {
    expect(matchesTriggerPhrase('safenet maddad', 'safenet madad')).toBe(true);
    expect(matchesTriggerPhrase('please safenett madad now', 'safenet madad')).toBe(true);
    expect(matchesTriggerPhrase('mera dost aa raha hai', 'safenet madad')).toBe(false);
  });

  it('matches help variants without needing the full wake phrase', () => {
    for (const heard of ['madad', 'help', 'help me', 'please help', 'bachao', 'बचाओ', 'मदद']) {
      expect(matchesHelpCall(heard)).toBe(true);
      expect(matchesTriggerPhrase(heard, 'safenet madad')).toBe(true);
    }
    expect(matchesHelpCall('hello dost')).toBe(false);
  });

  it('checks every recognition alternative', () => {
    expect(matchesAny(['hello', 'bachao'], matchesHelpCall)).toBe(true);
    expect(matchesAny(['hello', 'good morning'], matchesHelpCall)).toBe(false);
  });

  it('matches safe answers in Hindi and English', () => {
    expect(matchesSafeAnswer('main thik hun', 'main theek hoon')).toBe(true);
    expect(matchesSafeAnswer('मैं ठीक हूँ', 'main theek hoon')).toBe(true);
    expect(matchesSafeAnswer('I am safe', 'main theek hoon')).toBe(true);
    expect(matchesSafeAnswer('madad', 'main theek hoon')).toBe(false);
  });
});

describe('voice restart and status logic', () => {
  it('uses capped exponential restart backoff', () => {
    expect(restartDelayForAttempt(1)).toBe(400);
    expect(restartDelayForAttempt(2)).toBe(800);
    expect(restartDelayForAttempt(3)).toBe(1600);
    expect(restartDelayForAttempt(20)).toBe(8000);
  });

  it('stops only for permission or language errors', () => {
    expect(recognitionErrorAction('not-allowed')).toBe('stop-blocked');
    expect(recognitionErrorAction('service-not-allowed')).toBe('stop-blocked');
    expect(recognitionErrorAction('language-not-supported')).toBe('stop-unsupported');
    expect(recognitionErrorAction('no-speech')).toBe('restart');
    expect(recognitionErrorAction('network')).toBe('restart');
    expect(recognitionErrorAction('aborted')).toBe('restart');
  });

  it('explains listening, blocked and background states honestly', () => {
    expect(voiceStatusLabel({ status: 'listening', detail: '', attempt: 0 }))
      .toContain('Listening now');
    expect(voiceStatusLabel({ status: 'blocked', detail: '', attempt: 0 }))
      .toContain('Microphone blocked');
    expect(voiceStatusLabel({ status: 'paused', detail: '', attempt: 0 }))
      .toContain('cannot listen in the background');
  });
});
