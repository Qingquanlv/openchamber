import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useHostCapabilities } from '@/lib/app-studio/hostCapabilities';
import { isVSCodeRuntime } from '@/lib/desktop';

export function useComposerRuntime() {
    const { git: runtimeGit, vscode: vscodeApi, trackers: runtimeTrackers } = useRuntimeAPIs();
    const isVSCode = isVSCodeRuntime();
    const { isHostedStudio } = useHostCapabilities();

    return {
        runtimeGit, vscodeApi, runtimeTrackers, isVSCode, isHostedStudio,
    };
}
