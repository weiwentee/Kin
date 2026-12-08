import { createContext, useContext, useState } from 'react'

// The helper's screens are in Bahasa Indonesia. The EN switch in the top bar
// flips them to English so judges (and family) can read along.
// Usage: const { t } = useLang();  t('Sudah diminum', 'Taken')

const LangContext = createContext({ lang: 'id', setLang: () => {}, t: (id) => id })
const KEY = 'kin-helper-lang'

function readSaved() {
  try {
    return localStorage.getItem(KEY) === 'en' ? 'en' : 'id'
  } catch {
    return 'id' // storage can be blocked (private mode); default to Indonesian
  }
}

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(readSaved)

  function setLang(next) {
    setLangState(next)
    try {
      localStorage.setItem(KEY, next)
    } catch {
      // ignore: the switch still works for this visit
    }
  }

  const t = (id, en) => (lang === 'en' ? en : id)
  return <LangContext.Provider value={{ lang, setLang, t }}>{children}</LangContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useLang() {
  return useContext(LangContext)
}
