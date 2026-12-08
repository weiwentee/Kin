// Phone alerts for the family while Kin is open (in a tab or added to the home screen).
// Android Chrome only shows alerts through a service worker, so we register a tiny one (public/sw.js).
// Alerts when Kin is fully closed need web push and a server; that's on the roadmap.

export const canNotify = typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator

export function notifyPermission() {
  return canNotify ? Notification.permission : 'unsupported' // 'default' | 'granted' | 'denied'
}

export async function enableAlerts() {
  if (!canNotify) return 'unsupported'
  await navigator.serviceWorker.register('/sw.js')
  return Notification.requestPermission()
}

export async function showAlert(title, body, tag) {
  if (notifyPermission() !== 'granted') return
  const reg = (await navigator.serviceWorker.getRegistration('/sw.js')) ?? (await navigator.serviceWorker.register('/sw.js'))
  await reg.showNotification(title, { body, tag, icon: '/favicon.svg' })
}
