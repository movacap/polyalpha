import { Link } from 'react-router-dom'

export function Wordmark({ className = 'text-xl' }: { className?: string }) {
  return (
    <span className={`whitespace-nowrap font-extrabold tracking-tight ${className}`}>
      <span className="text-ink">Pol</span><span className="text-buy">Alpha</span>
    </span>
  )
}

export function Logo() {
  return (
    <Link to="/" className="flex items-center" aria-label="PolAlpha home">
      <Wordmark className="text-2xl" />
    </Link>
  )
}
