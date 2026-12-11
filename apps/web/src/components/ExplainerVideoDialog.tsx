import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { LoaderCircle, Play, RotateCcw, X } from 'lucide-react'

const ReactPlayer = lazy(() => import('react-player'))

type VideoState = 'loading' | 'ready' | 'error' | 'ended' | 'unavailable'

interface ExplainerVideoDialogProps {
  src?: string
  onClose: () => void
  onExploreDemo: () => void
  onGetStarted: () => void
}

export function ExplainerVideoDialog({
  src,
  onClose,
  onExploreDemo,
  onGetStarted,
}: ExplainerVideoDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const source = src?.trim() ?? ''
  const [videoState, setVideoState] = useState<VideoState>(source ? 'loading' : 'unavailable')
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    return () => { if (dialog.open) dialog.close() }
  }, [])

  const closeAnd = (action: () => void) => {
    onClose()
    action()
  }

  const retry = () => {
    setVideoState('loading')
    setRetryKey(key => key + 1)
  }

  return (
    <dialog
      ref={dialogRef}
      className="ld-video-dialog"
      aria-labelledby="ld-video-title"
      aria-describedby="ld-video-description"
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        }
      }}
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}
    >
      <header className="ld-video-dialog__header">
        <div>
          <span className="ld-video-eyebrow">THE 90-SECOND WALKTHROUGH</span>
          <h2 id="ld-video-title">See Pockiva in action</h2>
          <p id="ld-video-description">A quick look at giving your income a plan.</p>
        </div>
        <button className="ld-video-close" onClick={onClose} aria-label="Close video">
          <X size={20} aria-hidden="true" />
        </button>
      </header>

      <div className={`ld-video-dialog__stage${videoState === 'error' ? ' ld-video-dialog__stage--error' : ''}`}>
        {source && videoState !== 'error' && (
          <Suspense fallback={null}>
            <ReactPlayer
              key={retryKey}
              src={source}
              controls
              playsInline
              preload="metadata"
              width="100%"
              height="100%"
              style={{ width: '100%', height: '100%' }}
              onReady={() => setVideoState('ready')}
              onError={() => setVideoState('error')}
              onEnded={() => setVideoState('ended')}
            />
          </Suspense>
        )}

        {videoState === 'loading' && (
          <div className="ld-video-loading" role="status">
            <LoaderCircle size={28} aria-hidden="true" />
            <span>Loading the video…</span>
          </div>
        )}

        {(!source || videoState === 'error') && (
          <div className="ld-video-empty">
            <span className="ld-video-empty__icon"><Play size={22} aria-hidden="true" /></span>
            <h3>{videoState === 'error' ? 'The video couldn’t load.' : 'The video is being prepared.'}</h3>
            <p>
              {videoState === 'error'
                ? 'Please try again, or explore the interactive demo while we get the video ready.'
                : 'The 90-second walkthrough will be here soon. You can explore the interactive demo in the meantime.'}
            </p>
            {videoState === 'error' && (
              <div className="ld-video-empty__actions">
                <button className="ld-video-button ld-video-button--secondary" onClick={retry}>
                  <RotateCcw size={15} aria-hidden="true" /> Try again
                </button>
                <button className="ld-video-button ld-video-button--primary" onClick={() => closeAnd(onExploreDemo)}>
                  Go to interactive demo
                </button>
              </div>
            )}
          </div>
        )}

        {videoState === 'ended' && (
          <div className="ld-video-ended">
            <span>THANKS FOR WATCHING</span>
            <h3>Ready to make the plan yours?</h3>
          </div>
        )}
      </div>

      <footer className="ld-video-dialog__footer">
        {videoState !== 'error' && <span>Choose what to do next</span>}
        <div className="ld-video-actions">
          {videoState !== 'error' && (
            <button className="ld-video-button ld-video-button--secondary" onClick={() => closeAnd(onExploreDemo)}>
              Explore the interactive demo
            </button>
          )}
          <button className="ld-video-button ld-video-button--primary" onClick={() => closeAnd(onGetStarted)}>
            Get started, 7 days free
          </button>
        </div>
      </footer>
    </dialog>
  )
}
