import { todayKey, daysBetween, formatDate } from './dates';
import type { ForecastResult } from './forecast';
import { upliftPercent } from './forecast';

export type PermissionState = NotificationPermission | 'unsupported';

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getPermission(): PermissionState {
  if (!notificationsSupported()) return 'unsupported';
  return Notification.permission;
}

export async function requestPermission(): Promise<PermissionState> {
  if (!notificationsSupported()) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export function showLocalNotification(title: string, body: string, tag: string): void {
  if (!notificationsSupported() || Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      tag,
      icon: `${import.meta.env.BASE_URL}favicon.svg`,
      badge: `${import.meta.env.BASE_URL}favicon.svg`,
    });
  } catch {
    // Notifications can be blocked at the OS level; the in-app plan still works.
  }
}

export interface Reminder {
  key: string;
  title: string;
  body: string;
}

/**
 * A reminder is produced at most once per day. It prefers "window starts
 * tomorrow" and falls back to "window is active today".
 */
export function buildReminder(forecast: ForecastResult, leadDays: number): Reminder | null {
  if (!forecast.ready || !forecast.window) return null;
  const today = todayKey();
  const todayPoint = forecast.days.find((day) => day.date === today);
  const tomorrow = forecast.days.find((day) => daysBetween(today, day.date) === 1);
  const uplift = upliftPercent(forecast.window.uplift);
  const upliftText = uplift != null ? `${uplift > 0 ? '+' : ''}${uplift}% vs follicular baseline` : 'physiological late-luteal window';

  if (todayPoint && (todayPoint.level === 'elevated' || todayPoint.level === 'peak')) {
    return {
      key: `${today}:active`,
      title: `Insulin resistance window is active — cycle day ${todayPoint.cycleDay}`,
      body: `Your learned insulin need is ${upliftText}. Review basal and bolus before the next meal. Not medical advice.`,
    };
  }

  if (tomorrow && (tomorrow.level === 'elevated' || tomorrow.level === 'peak') && leadDays >= 1) {
    return {
      key: `${today}:lead`,
      title: `Resistance window starts tomorrow — ${formatDate(tomorrow.date, 'short')}`,
      body: `Cycle day ${tomorrow.cycleDay} begins the ${upliftText} window. Plan a basal review with your care team.`,
    };
  }

  return null;
}
