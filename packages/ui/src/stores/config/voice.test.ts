import { expect, test } from 'bun:test';
import { getSafeStorage } from '../utils/safeStorage';
import { createVoiceSettings } from './voice';

const load = () => createVoiceSettings(() => undefined, () => {
    throw new Error('Reading preferences does not need a live store');
});

test('voice settings start and retain changes without a usable localStorage', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {} });
    try {
        const settings = load();
        expect(settings.sttCorrectTranscript).toBe(false);
        settings.setSpeechVolume(0);
        settings.setShowMessageTTSButtons(true);
        expect(load()).toMatchObject({ speechVolume: 0, showMessageTTSButtons: true });
    } finally {
        if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
        else Reflect.deleteProperty(globalThis, 'localStorage');
        getSafeStorage().removeItem('speechVolume');
        getSafeStorage().removeItem('showMessageTTSButtons');
    }
});

test('voice settings retain legacy values and reject out-of-range numbers', () => {
    const saved = {
        sttProvider: 'server',
        openaiCompatibleTtsModel: 'speaches-ai/Kokoro-82M-v1.0-ONNX',
        ttsFollowTextLanguage: 'false',
        sttCorrectTranscript: 'true',
        speechRate: '1.25',
        speechPitch: '3',
        summarizeCharacterThreshold: '49',
        summarizeMaxLength: '2000',
    };
    const storage = getSafeStorage();
    try {
        for (const [key, value] of Object.entries(saved)) storage.setItem(key, value);
        expect(load()).toMatchObject({
            sttProvider: 'openai-compatible', openaiCompatibleTtsModel: 'kokoro',
            ttsFollowTextLanguage: false, sttCorrectTranscript: true,
            speechRate: 1.25, speechPitch: 1, summarizeCharacterThreshold: 200, summarizeMaxLength: 2000,
        });
    } finally {
        for (const key of Object.keys(saved)) storage.removeItem(key);
    }
});
