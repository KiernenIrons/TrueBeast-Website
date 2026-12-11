import { Suspense, lazy, useEffect } from 'react'
import { Routes, Route, useLocation } from 'react-router-dom'
import { trackPageView } from './lib/analytics'

// Lazy-load all pages for code-splitting
const Home = lazy(() => import('./pages/Home'))
const Tools = lazy(() => import('./pages/Tools'))
const TechSupport = lazy(() => import('./pages/TechSupport'))
const Ticket = lazy(() => import('./pages/Ticket'))
const MyTickets = lazy(() => import('./pages/MyTickets'))
const Giveaways = lazy(() => import('./pages/Giveaways'))
const Merch = lazy(() => import('./pages/Merch'))
const MerchProduct = lazy(() => import('./pages/MerchProduct'))
const MerchTrack = lazy(() => import('./pages/MerchTrack'))
const Games = lazy(() => import('./pages/Games'))
const Admin = lazy(() => import('./pages/Admin'))
const Account = lazy(() => import('./pages/Account'))
const ResumeBuilder = lazy(() => import('./pages/tools/ResumeBuilder'))
const MultiChat = lazy(() => import('./pages/tools/MultiChat'))
const ButtonBoard = lazy(() => import('./pages/tools/ButtonBoard'))
const QRGenerator = lazy(() => import('./pages/tools/QRGenerator'))
const Ripple = lazy(() => import('./pages/tools/Ripple'))
const SocialsRotator = lazy(() => import('./pages/tools/SocialsRotator'))
const CreateMeet = lazy(() => import('./pages/tools/meet/CreateMeet'))
const MeetEvent = lazy(() => import('./pages/tools/meet/MeetEvent'))
const CloutClicker = lazy(() => import('./pages/games/CloutClicker'))
const SubmitReview = lazy(() => import('./pages/SubmitReview'))
const Schedule = lazy(() => import('./pages/Schedule'))
const CardsLeaderboard = lazy(() => import('./pages/cards/Leaderboard'))
const CardsProfile = lazy(() => import('./pages/cards/Profile'))
const CardsOverlay = lazy(() => import('./pages/overlay/CardsOverlay'))
const Recording = lazy(() => import('./pages/Recording'))
const PuzzleLobby = lazy(() => import('./pages/games/puzzles/Lobby'))
const PuzzleCreate = lazy(() => import('./pages/games/puzzles/Create'))
const PuzzleRoom = lazy(() => import('./pages/games/puzzles/Room'))
const PuzzleSoundPicker = lazy(() => import('./pages/games/puzzles/SoundPicker'))
const PuzzleGroups = lazy(() => import('./pages/games/puzzles/Groups').then(m => ({ default: m.PuzzleGroups })))
const PuzzleGroupPage = lazy(() => import('./pages/games/puzzles/Groups').then(m => ({ default: m.PuzzleGroupPage })))
const PuzzleOverlay = lazy(() => import('./pages/overlay/PuzzleOverlay'))

function LoadingFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0a0a0f]">
      <div className="animate-pulse text-white/40 text-lg font-light tracking-wide">
        Loading...
      </div>
    </div>
  )
}

export default function App() {
  const { pathname } = useLocation()
  useEffect(() => { trackPageView(pathname) }, [pathname])

  return (
    <Suspense fallback={<LoadingFallback />}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/tools" element={<Tools />} />
        <Route path="/tools/resume-builder" element={<ResumeBuilder />} />
        <Route path="/tools/multichat" element={<MultiChat />} />
        <Route path="/tools/buttonboard" element={<ButtonBoard />} />
        <Route path="/tools/qr-generator" element={<QRGenerator />} />
        <Route path="/tools/ripple" element={<Ripple />} />
        <Route path="/tools/socials-rotator" element={<SocialsRotator />} />
        <Route path="/meet" element={<CreateMeet />} />
        <Route path="/meet/:id" element={<MeetEvent />} />
        <Route path="/rec/:id" element={<Recording />} />
        <Route path="/tech-support" element={<TechSupport />} />
        <Route path="/ticket" element={<Ticket />} />
        <Route path="/my-tickets" element={<MyTickets />} />
        <Route path="/submit-review" element={<SubmitReview />} />
        <Route path="/merch" element={<Merch />} />
        <Route path="/merch/track" element={<MerchTrack />} />
        <Route path="/merch/:handle" element={<MerchProduct />} />
        <Route path="/giveaways" element={<Giveaways />} />
        <Route path="/games" element={<Games />} />
        <Route path="/games/clout-clicker" element={<CloutClicker />} />
        <Route path="/games/puzzles" element={<PuzzleLobby />} />
        <Route path="/games/puzzles/new" element={<PuzzleCreate />} />
        <Route path="/games/puzzles/sounds" element={<PuzzleSoundPicker />} />
        <Route path="/games/puzzles/groups" element={<PuzzleGroups />} />
        <Route path="/games/puzzles/groups/:id" element={<PuzzleGroupPage />} />
        <Route path="/games/puzzles/:id" element={<PuzzleRoom />} />
        <Route path="/overlay/puzzle/:id" element={<PuzzleOverlay />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/account" element={<Account />} />
        <Route path="/schedule" element={<Schedule />} />
        <Route path="/cards" element={<CardsLeaderboard />} />
        <Route path="/cards/u/:login" element={<CardsProfile />} />
        <Route path="/overlay/cards" element={<CardsOverlay />} />
      </Routes>
    </Suspense>
  )
}
