// Route native back through the loaded Planner before allowing the app to exit.
// The fallback is for an older hosted Planner during a rolling deployment.
const BACK_SCRIPT = 'if(!window.plannerBack||!window.plannerBack(true)){window.ReactNativeWebView?.postMessage(JSON.stringify({type:"planner-exit"}));} true;';

export function handlePlannerHardwareBack(ready: boolean, inject?: (script: string) => void): boolean {
    if (!ready || !inject) return false;
    inject(BACK_SCRIPT);
    return true;
}
