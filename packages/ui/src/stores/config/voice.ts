import { type ConfigSlice } from './types';
import { EMPTY_VOICE_API_KEYS, updateVoiceApiKeys, migrateLegacyVoiceApiKeys, fetchVoiceApiKeys } from '@/lib/voiceKeysApi';
import { getSafeStorage } from '../utils/safeStorage';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { updateDesktopSettings } from '@/lib/persistence';

let voiceApiKeysLoad: { runtimeKey: string; promise: Promise<void> } | null = null;

const readVoicePreferences = () => {
    const storage = getSafeStorage();
    const voice = storage.getItem('voiceProvider');
    const voiceId = Number.parseInt(storage.getItem('localTtsVoiceId') ?? '', 10);
    const ttsModel = storage.getItem('openaiCompatibleTtsModel');
    const stt = storage.getItem('sttProvider');
    const input = storage.getItem('ttsInputMode');

    const level = (key: string, min: number, max: number) => {
        const value = Number.parseFloat(storage.getItem(key) ?? '');
        return value >= min && value <= max ? value : 1;
    };
    const summaryLength = (key: string, fallback: number) => {
        const value = Number.parseInt(storage.getItem(key) ?? '', 10);
        return value >= 50 && value <= 2000 ? value : fallback;
    };

    return {
        voiceProvider: voice === 'openai' || voice === 'local' || voice === 'say' || voice === 'openai-compatible' ? voice : 'browser',
        speechRate: level('speechRate', 0.5, 2),
        speechPitch: level('speechPitch', 0.5, 2),
        speechVolume: level('speechVolume', 0, 1),
        sayVoice: storage.getItem('sayVoice') || 'Samantha',
        localTtsVoiceId: Number.isInteger(voiceId) && voiceId >= 0 ? voiceId : 0,
        localTtsModelId: storage.getItem('localTtsModelId') || 'kokoro-en-v0_19',
        ttsFollowTextLanguage: (storage.getItem('ttsFollowTextLanguage') ?? 'true') === 'true',
        browserVoice: storage.getItem('browserVoice') ?? '',
        openaiVoice: storage.getItem('openaiVoice') || 'nova',
        openaiCompatibleUrl: storage.getItem('openaiCompatibleUrl') ?? '',
        openaiCompatibleVoice: storage.getItem('openaiCompatibleVoice') || 'af_sky',
        openaiCompatibleTtsModel: ttsModel && ttsModel !== 'speaches-ai/Kokoro-82M-v1.0-ONNX' ? ttsModel : 'kokoro',
        openaiCompatibleTtsEndpointPath: storage.getItem('openaiCompatibleTtsEndpointPath') ?? '',
        openaiCompatibleKeyProvider: storage.getItem('openaiCompatibleKeyProvider') ?? undefined,
        dictationEnabled: storage.getItem('dictationEnabled') !== 'false',
        dictationAutoSend: storage.getItem('dictationAutoSend') === 'true',
        sttProvider: stt === 'openai-compatible' || stt === 'server' ? 'openai-compatible' : 'local',
        sttServerUrl: storage.getItem('sttServerUrl') || 'http://localhost:8001/v1',
        sttModel: storage.getItem('sttModel') || 'deepdml/faster-whisper-large-v3-turbo-ct2',
        sttEndpointPath: storage.getItem('sttEndpointPath') ?? '',
        sttKeyProvider: storage.getItem('sttKeyProvider') ?? undefined,
        sttLocalModel: storage.getItem('sttLocalModel') ?? '',
        sttLanguage: storage.getItem('sttLanguage') ?? '',
        sttCorrectTranscript: storage.getItem('sttCorrectTranscript') === 'true',
        showMessageTTSButtons: storage.getItem('showMessageTTSButtons') === 'true',
        autoReadAloudEnabled: storage.getItem('autoReadAloudEnabled') === 'true',
        ttsInputMode: input === 'raw' || input === 'summarized' ? input : 'sanitized',
        ttsChunkedMode: storage.getItem('ttsChunkedMode') === 'true',
        summarizeMessageTTS: storage.getItem('summarizeMessageTTS') === 'true',
        summarizeVoiceConversation: storage.getItem('summarizeVoiceConversation') === 'true',
        summarizeCharacterThreshold: summaryLength('summarizeCharacterThreshold', 200),
        summarizeMaxLength: summaryLength('summarizeMaxLength', 500),
    } as const;
};

export const createVoiceSettings: ConfigSlice<
    | 'voiceProvider'
    | 'speechRate'
    | 'speechPitch'
    | 'speechVolume'
    | 'sayVoice'
    | 'localTtsVoiceId'
    | 'localTtsModelId'
    | 'ttsFollowTextLanguage'
    | 'browserVoice'
    | 'openaiVoice'
    | 'voiceApiKeys'
    | 'openaiCompatibleUrl'
    | 'openaiCompatibleVoice'
    | 'openaiCompatibleTtsModel'
    | 'openaiCompatibleTtsEndpointPath'
    | 'openaiCompatibleKeyProvider'
    | 'dictationEnabled'
    | 'dictationAutoSend'
    | 'sttProvider'
    | 'sttServerUrl'
    | 'sttModel'
    | 'sttEndpointPath'
    | 'sttKeyProvider'
    | 'sttLocalModel'
    | 'sttLanguage'
    | 'sttCorrectTranscript'
    | 'showMessageTTSButtons'
    | 'autoReadAloudEnabled'
    | 'ttsInputMode'
    | 'ttsChunkedMode'
    | 'summarizeMessageTTS'
    | 'summarizeVoiceConversation'
    | 'summarizeCharacterThreshold'
    | 'summarizeMaxLength'
    | 'setVoiceProvider'
    | 'setSpeechRate'
    | 'setSpeechPitch'
    | 'setSpeechVolume'
    | 'setSayVoice'
    | 'setLocalTtsVoiceId'
    | 'setLocalTtsModelId'
    | 'setTtsFollowTextLanguage'
    | 'setBrowserVoice'
    | 'setOpenaiVoice'
    | 'setVoiceApiKey'
    | 'refreshVoiceApiKeys'
    | 'setOpenaiCompatibleUrl'
    | 'setOpenaiCompatibleVoice'
    | 'setOpenaiCompatibleTtsModel'
    | 'setOpenaiCompatibleTtsEndpointPath'
    | 'setOpenaiCompatibleKeyProvider'
    | 'setDictationEnabled'
    | 'setSttCorrectTranscript'
    | 'setDictationAutoSend'
    | 'setSttProvider'
    | 'setSttServerUrl'
    | 'setSttModel'
    | 'setSttEndpointPath'
    | 'setSttKeyProvider'
    | 'setSttLocalModel'
    | 'setSttLanguage'
    | 'setShowMessageTTSButtons'
    | 'setAutoReadAloudEnabled'
    | 'setTtsInputMode'
    | 'setTtsChunkedMode'
    | 'setSummarizeMessageTTS'
    | 'setSummarizeVoiceConversation'
    | 'setSummarizeCharacterThreshold'
    | 'setSummarizeMaxLength'
> = (set) => ({
    ...readVoicePreferences(),
    voiceApiKeys: EMPTY_VOICE_API_KEYS,

    setVoiceProvider: (provider: 'browser' | 'local' | 'openai' | 'openai-compatible' | 'say') => {
        set({ voiceProvider: provider });
        getSafeStorage().setItem('voiceProvider', provider);
    },

    setSpeechRate: (rate: number) => {
        const clampedRate = Math.max(0.5, Math.min(2, rate));
        set({ speechRate: clampedRate });
        getSafeStorage().setItem('speechRate', String(clampedRate));
    },

    setSpeechPitch: (pitch: number) => {
        const clampedPitch = Math.max(0.5, Math.min(2, pitch));
        set({ speechPitch: clampedPitch });
        getSafeStorage().setItem('speechPitch', String(clampedPitch));
    },

    setSpeechVolume: (volume: number) => {
        const clampedVolume = Math.max(0, Math.min(1, volume));
        set({ speechVolume: clampedVolume });
        getSafeStorage().setItem('speechVolume', String(clampedVolume));
    },

    setSayVoice: (voice: string) => {
        set({ sayVoice: voice });
        getSafeStorage().setItem('sayVoice', voice);
    },

    setLocalTtsVoiceId: (voiceId: number) => {
        set({ localTtsVoiceId: voiceId });
        getSafeStorage().setItem('localTtsVoiceId', String(voiceId));
    },

    setLocalTtsModelId: (modelId: string) => {
        set({ localTtsModelId: modelId });
        getSafeStorage().setItem('localTtsModelId', modelId);
    },

    setTtsFollowTextLanguage: (enabled: boolean) => {
        set({ ttsFollowTextLanguage: enabled });
        getSafeStorage().setItem('ttsFollowTextLanguage', String(enabled));
    },

    setBrowserVoice: (voice: string) => {
        set({ browserVoice: voice });
        getSafeStorage().setItem('browserVoice', voice);
    },

    setOpenaiVoice: (voice: string) => {
        set({ openaiVoice: voice });
        getSafeStorage().setItem('openaiVoice', voice);
    },

    setVoiceApiKey: async (kind, apiKey, speechServer) => {
        try {
            set({ voiceApiKeys: await updateVoiceApiKeys({ [kind]: apiKey }, speechServer) });
            return true;
        } catch (error) {
            console.warn('Failed to save voice API key:', error);
            return false;
        }
    },

    refreshVoiceApiKeys: (options) => {
        const runtimeKey = getRuntimeKey();
        if (!options?.force && voiceApiKeysLoad?.runtimeKey === runtimeKey) {
            return voiceApiKeysLoad.promise;
        }
        const promise = (async () => {
            try {
                const migrated = await migrateLegacyVoiceApiKeys();
                const voiceApiKeys = migrated ?? await fetchVoiceApiKeys();
                if (getRuntimeKey() === runtimeKey) set({ voiceApiKeys });
            } catch (error) {
                if (getRuntimeKey() === runtimeKey) set({ voiceApiKeys: EMPTY_VOICE_API_KEYS });
                console.warn('Failed to read voice API keys:', error);
            }
        })();
        voiceApiKeysLoad = { runtimeKey, promise };
        return promise;
    },

    setOpenaiCompatibleUrl: (url: string) => {
        set({ openaiCompatibleUrl: url });
        getSafeStorage().setItem('openaiCompatibleUrl', url);
    },


    setOpenaiCompatibleVoice: (voice: string) => {
        set({ openaiCompatibleVoice: voice });
        getSafeStorage().setItem('openaiCompatibleVoice', voice);
    },

    setOpenaiCompatibleTtsModel: (model: string) => {
        set({ openaiCompatibleTtsModel: model });
        getSafeStorage().setItem('openaiCompatibleTtsModel', model);
    },

    setOpenaiCompatibleTtsEndpointPath: (path: string) => {
        set({ openaiCompatibleTtsEndpointPath: path });
        getSafeStorage().setItem('openaiCompatibleTtsEndpointPath', path);
    },

    setOpenaiCompatibleKeyProvider: (providerId: string) => {
        set({ openaiCompatibleKeyProvider: providerId });
        getSafeStorage().setItem('openaiCompatibleKeyProvider', providerId);
    },

    setDictationEnabled: (enabled: boolean) => {
        set({ dictationEnabled: enabled });
        getSafeStorage().setItem('dictationEnabled', String(enabled));
        updateDesktopSettings({ dictationEnabled: enabled }).catch(() => {});
    },

    setSttCorrectTranscript: (enabled: boolean) => {
        set({ sttCorrectTranscript: enabled });
        getSafeStorage().setItem('sttCorrectTranscript', String(enabled));
        updateDesktopSettings({ sttCorrectTranscript: enabled }).catch(() => {});
    },

    setDictationAutoSend: (enabled: boolean) => {
        set({ dictationAutoSend: enabled });
        getSafeStorage().setItem('dictationAutoSend', String(enabled));
        updateDesktopSettings({ dictationAutoSend: enabled }).catch(() => {});
    },

    setSttProvider: (provider: 'local' | 'openai-compatible') => {
        set({ sttProvider: provider });
        getSafeStorage().setItem('sttProvider', provider);
        updateDesktopSettings({ sttProvider: provider }).catch(() => {});
    },

    setSttServerUrl: (url: string) => {
        set({ sttServerUrl: url });
        getSafeStorage().setItem('sttServerUrl', url);
        updateDesktopSettings({ sttServerUrl: url }).catch(() => {});
    },


    setSttModel: (model: string) => {
        set({ sttModel: model });
        getSafeStorage().setItem('sttModel', model);
        updateDesktopSettings({ sttModel: model }).catch(() => {});
    },

    setSttEndpointPath: (path: string) => {
        set({ sttEndpointPath: path });
        getSafeStorage().setItem('sttEndpointPath', path);
        updateDesktopSettings({ sttEndpointPath: path }).catch(() => {});
    },

    setSttKeyProvider: (providerId: string) => {
        set({ sttKeyProvider: providerId });
        getSafeStorage().setItem('sttKeyProvider', providerId);
        updateDesktopSettings({ sttKeyProvider: providerId }).catch(() => {});
    },

    setSttLocalModel: (model: string) => {
        set({ sttLocalModel: model });
        getSafeStorage().setItem('sttLocalModel', model);
        updateDesktopSettings({ sttLocalModel: model }).catch(() => {});
    },

    setSttLanguage: (lang: string) => {
        set({ sttLanguage: lang });
        getSafeStorage().setItem('sttLanguage', lang);
        updateDesktopSettings({ sttLanguage: lang }).catch(() => {});
    },

    setShowMessageTTSButtons: (show: boolean) => {
        set({ showMessageTTSButtons: show });
        getSafeStorage().setItem('showMessageTTSButtons', String(show));
    },

    setAutoReadAloudEnabled: (enabled: boolean) => {
        set({ autoReadAloudEnabled: enabled });
        getSafeStorage().setItem('autoReadAloudEnabled', String(enabled));
    },

    setTtsInputMode: (mode: 'sanitized' | 'raw' | 'summarized') => {
        set({ ttsInputMode: mode });
        getSafeStorage().setItem('ttsInputMode', mode);
    },

    setTtsChunkedMode: (enabled: boolean) => {
        set({ ttsChunkedMode: enabled });
        getSafeStorage().setItem('ttsChunkedMode', String(enabled));
    },

    setSummarizeMessageTTS: (enabled: boolean) => {
        set({ summarizeMessageTTS: enabled });
        getSafeStorage().setItem('summarizeMessageTTS', String(enabled));
    },

    setSummarizeVoiceConversation: (enabled: boolean) => {
        set({ summarizeVoiceConversation: enabled });
        getSafeStorage().setItem('summarizeVoiceConversation', String(enabled));
    },

    setSummarizeCharacterThreshold: (threshold: number) => {
        const clamped = Math.max(50, Math.min(2000, threshold));
        set({ summarizeCharacterThreshold: clamped });
        getSafeStorage().setItem('summarizeCharacterThreshold', String(clamped));
    },

    setSummarizeMaxLength: (maxLength: number) => {
        const clamped = Math.max(50, Math.min(2000, maxLength));
        set({ summarizeMaxLength: clamped });
        getSafeStorage().setItem('summarizeMaxLength', String(clamped));
    },
});
