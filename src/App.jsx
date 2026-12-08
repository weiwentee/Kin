import { Navigate, Route, Routes } from 'react-router-dom'
import { RequireRole, RoleRedirect } from './components/Guards'
import Login from './pages/Login'
import FamilyHome from './pages/FamilyHome'
import Setup from './pages/Setup'
import Visit from './pages/Visit'
import Medicines from './pages/Medicines'
import Calendar from './pages/Calendar'
import Inbox from './pages/Inbox'
import Actions from './pages/Actions'
import Messages from './pages/Messages'
import Supplies from './pages/Supplies'
import HelperSupplies from './pages/HelperSupplies'
import Health from './pages/Health'
import HealthScan from './pages/HealthScan'
import HelperHome from './pages/HelperHome'
import HelperNote from './pages/HelperNote'
import { LangProvider } from './lib/lang'

function App() {
  return (
    <LangProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<RoleRedirect />} />

        {/* Family pages */}
        <Route path="/family" element={<RequireRole role="family"><FamilyHome /></RequireRole>} />
        <Route path="/setup" element={<RequireRole role="family"><Setup /></RequireRole>} />
        <Route path="/visit" element={<RequireRole role="family"><Visit /></RequireRole>} />
        <Route path="/medicines" element={<RequireRole role="family"><Medicines /></RequireRole>} />
        <Route path="/inbox" element={<RequireRole role="family"><Inbox /></RequireRole>} />
        <Route path="/actions" element={<RequireRole role="family"><Actions /></RequireRole>} />
        <Route path="/supplies" element={<RequireRole role="family"><Supplies /></RequireRole>} />
        <Route path="/health" element={<RequireRole role="family"><Health /></RequireRole>} />
        <Route path="/health/scan" element={<RequireRole role="family"><HealthScan /></RequireRole>} />
        <Route path="/messages" element={<RequireRole role="family"><Messages /></RequireRole>} />
        <Route path="/calendar" element={<RequireRole role="family"><Calendar /></RequireRole>} />

        {/* Helper pages */}
        <Route path="/helper" element={<RequireRole role="helper"><HelperHome /></RequireRole>} />
        <Route path="/helper/supplies" element={<RequireRole role="helper"><HelperSupplies /></RequireRole>} />
        <Route path="/helper/note" element={<RequireRole role="helper"><HelperNote /></RequireRole>} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </LangProvider>
  )
}

export default App
