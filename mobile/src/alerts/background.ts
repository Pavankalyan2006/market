import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { evaluateAlerts, shouldRunInBackground } from './engine';

export const ALERT_TASK = 'marketmind-alerts';

// Must be defined in global scope (imported from the root layout).
TaskManager.defineTask(ALERT_TASK, async () => {
  try {
    if (shouldRunInBackground()) await evaluateAlerts({ maxSymbols: 15 });
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export async function registerAlertTask() {
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) return false;
    const registered = await TaskManager.isTaskRegisteredAsync(ALERT_TASK);
    if (!registered) await BackgroundTask.registerTaskAsync(ALERT_TASK, { minimumInterval: 15 });
    return true;
  } catch { return false; }
}
