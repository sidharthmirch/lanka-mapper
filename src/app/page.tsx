import dynamic from 'next/dynamic'

const HomePage = dynamic(() => import('@/app/HomePage'), {
  ssr: false,
  loading: () => (
    <div className="flex h-screen w-screen flex-col bg-ground">
      <div className="flex h-12 items-center bg-rail px-4">
        <span className="font-semi text-l font-bold text-rail-ink">Lanka Mapper</span>
      </div>
      <div className="flex flex-1 items-center justify-center">
        <span role="status" className="text-m text-ink-2">Loading…</span>
      </div>
    </div>
  ),
})

export default function Home() {
  return <HomePage />
}
