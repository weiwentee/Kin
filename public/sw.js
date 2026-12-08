// Kin's service worker. It only exists so the phone can show missed-dose alerts.
// It does not cache anything or work offline.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

// Tapping an alert opens (or focuses) the family screen
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const open = wins.find((w) => new URL(w.url).pathname.startsWith('/family'))
      return open ? open.focus() : self.clients.openWindow('/family')
    }),
  )
})
