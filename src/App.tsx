import { Suspense, useEffect } from 'react'
import { lazyPage } from './lib/lazyPage'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import ScrollManager from '@/components/layout/ScrollManager'
import { trackPageView } from './lib/analytics'

// Lazy-load all pages for code-splitting
const Home = lazyPage(() => import('./pages/Home'))
const Tools = lazyPage(() => import('./pages/Tools'))
const TechSupport = lazyPage(() => import('./pages/TechSupport'))
const Ticket = lazyPage(() => import('./pages/Ticket'))
const MyTickets = lazyPage(() => import('./pages/MyTickets'))
const Giveaways = lazyPage(() => import('./pages/Giveaways'))
const Merch = lazyPage(() => import('./pages/Merch'))
const MerchProduct = lazyPage(() => import('./pages/MerchProduct'))
const MerchTrack = lazyPage(() => import('./pages/MerchTrack'))
const OrderTrack = lazyPage(() => import('./pages/OrderTrack'))
const OrderReceipt = lazyPage(() => import('./pages/OrderReceipt'))
const ResetPassword = lazyPage(() => import('./pages/ResetPassword'))
const VerifyEmail = lazyPage(() => import('./pages/VerifyEmail'))
const Games = lazyPage(() => import('./pages/Games'))
const Admin = lazyPage(() => import('./pages/Admin'))
const Account = lazyPage(() => import('./pages/Account'))
const ResumeBuilder = lazyPage(() => import('./pages/tools/ResumeBuilder'))
const MultiChat = lazyPage(() => import('./pages/tools/MultiChat'))
const DeckPc = lazyPage(() => import('./pages/tools/deck/DeckPc'))
const DeckRemote = lazyPage(() => import('./pages/tools/deck/DeckRemote'))
const QRGenerator = lazyPage(() => import('./pages/tools/QRGenerator'))
const Ripple = lazyPage(() => import('./pages/tools/Ripple'))
const SocialsRotator = lazyPage(() => import('./pages/tools/SocialsRotator'))
const FileConverter = lazyPage(() => import('./pages/tools/FileConverter'))
const YouTubeDownloader = lazyPage(() => import('./pages/tools/YouTubeDownloader'))
const CreateMeet = lazyPage(() => import('./pages/tools/meet/CreateMeet'))
const MeetEvent = lazyPage(() => import('./pages/tools/meet/MeetEvent'))
const CloutClicker = lazyPage(() => import('./pages/games/CloutClicker'))
const Reviews = lazyPage(() => import('./pages/Reviews'))
const Schedule = lazyPage(() => import('./pages/Schedule'))
const CardsLeaderboard = lazyPage(() => import('./pages/cards/Leaderboard'))
const CardsProfile = lazyPage(() => import('./pages/cards/Profile'))
const CardsOverlay = lazyPage(() => import('./pages/overlay/CardsOverlay'))
const Recording = lazyPage(() => import('./pages/Recording'))
const PuzzleLobby = lazyPage(() => import('./pages/games/puzzles/Lobby'))
const PuzzleCreate = lazyPage(() => import('./pages/games/puzzles/Create'))
const PuzzleRoom = lazyPage(() => import('./pages/games/puzzles/Room'))

const PuzzleGroups = lazyPage(() => import('./pages/games/puzzles/Groups').then(m => ({ default: m.PuzzleGroups })))
const PuzzleGroupPage = lazyPage(() => import('./pages/games/puzzles/Groups').then(m => ({ default: m.PuzzleGroupPage })))
const PuzzleOverlay = lazyPage(() => import('./pages/overlay/PuzzleOverlay'))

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
    <>
    <ScrollManager />
    <Suspense fallback={<LoadingFallback />}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/tools" element={<Tools />} />
        <Route path="/tools/resume-builder" element={<ResumeBuilder />} />
        <Route path="/tools/multichat" element={<MultiChat />} />
        <Route path="/deck" element={<DeckPc />} />
        <Route path="/d" element={<DeckRemote />} />
        <Route path="/tools/buttonboard" element={<Navigate to="/deck" replace />} />
        <Route path="/tools/deck" element={<Navigate to="/deck" replace />} />
        <Route path="/tools/qr-generator" element={<QRGenerator />} />
        <Route path="/tools/ripple" element={<Ripple />} />
        <Route path="/tools/socials-rotator" element={<SocialsRotator />} />
        <Route path="/tools/file-converter" element={<FileConverter />} />
        {/* Search landing pages: /tools/file-converter/jpg-to-png etc. (list in src/data/seo.json, prebuilt by scripts/og-routes.mjs) */}
        <Route path="/tools/file-converter/:pair" element={<FileConverter />} />
        <Route path="/tools/youtube-downloader" element={<YouTubeDownloader />} />
        <Route path="/meet" element={<CreateMeet />} />
        <Route path="/meet/:id" element={<MeetEvent />} />
        <Route path="/rec/:id" element={<Recording />} />
        <Route path="/tech-support" element={<TechSupport />} />
        <Route path="/ticket" element={<Ticket />} />
        <Route path="/my-tickets" element={<MyTickets />} />
        <Route path="/reviews" element={<Reviews />} />
        <Route path="/submit-review" element={<Navigate to="/reviews" replace />} />
        <Route path="/merch" element={<Merch />} />
        <Route path="/merch/track" element={<MerchTrack />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/merch/:handle" element={<MerchProduct />} />
        <Route path="/giveaways" element={<Giveaways />} />
        <Route path="/games" element={<Games />} />
        <Route path="/games/clout-clicker" element={<CloutClicker />} />
        <Route path="/games/puzzles" element={<PuzzleLobby />} />
        <Route path="/games/puzzles/new" element={<PuzzleCreate />} />
        <Route path="/games/puzzles/sounds" element={<Navigate to="/games/puzzles" replace />} />
        <Route path="/games/puzzles/groups" element={<PuzzleGroups />} />
        <Route path="/games/puzzles/groups/:id" element={<PuzzleGroupPage />} />
        <Route path="/games/puzzles/:id" element={<PuzzleRoom />} />
        <Route path="/overlay/puzzle/:id" element={<PuzzleOverlay />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/account" element={<Account />} />
        <Route path="/account/orders/:id" element={<OrderTrack />} />
        <Route path="/account/orders/:id/receipt" element={<OrderReceipt />} />
        <Route path="/admin/orders/:id" element={<OrderTrack admin />} />
        <Route path="/admin/orders/:id/receipt" element={<OrderReceipt admin />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/schedule" element={<Schedule />} />
        <Route path="/cards" element={<CardsLeaderboard />} />
        <Route path="/cards/u/:login" element={<CardsProfile />} />
        <Route path="/overlay/cards" element={<CardsOverlay />} />
      </Routes>
    </Suspense>
    </>
  )
}
