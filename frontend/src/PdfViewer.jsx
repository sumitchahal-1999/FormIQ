
import { useEffect, useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

const HANDLE_POSITIONS = [
  ['nw', '0%', '0%'],
  ['n', '50%', '0%'],
  ['ne', '100%', '0%'],
  ['e', '100%', '50%'],
  ['se', '100%', '100%'],
  ['s', '50%', '100%'],
  ['sw', '0%', '100%'],
  ['w', '0%', '50%']
]

export default function PdfViewer({
  file,
  page,
  onPageChange,
  onPageCount,
  mode = 'reference',
  rectangles = [],
  selectedRectangleId = null,
  onRectangleCreate,
  onRectangleUpdate,
  onRectangleSelect,
  selectedPages = []
}) {
  const canvasRef = useRef(null)
  const wrapperRef = useRef(null)

  const [pageCount, setPageCount] = useState(0)
  const [renderSize, setRenderSize] = useState({ width: 0, height: 0 })
  const [interaction, setInteraction] = useState(null)
  const [draft, setDraft] = useState(null)

  useEffect(() => {
    let cancelled = false
    let loadingTask

    async function render() {
      if (!file) return

      const bytes = await file.arrayBuffer()
      loadingTask = pdfjsLib.getDocument({ data: bytes })

      const pdf = await loadingTask.promise
      if (cancelled) return

      setPageCount(pdf.numPages)
      onPageCount?.(pdf.numPages)

      if (page < 1 || page > pdf.numPages) return

      const pdfPage = await pdf.getPage(page)
      const viewport = pdfPage.getViewport({ scale: 1.35 })
      const canvas = canvasRef.current

      if (!canvas || cancelled) return

      const context = canvas.getContext('2d')

      canvas.width = viewport.width
      canvas.height = viewport.height

      setRenderSize({
        width: viewport.width,
        height: viewport.height
      })

      await pdfPage.render({
        canvasContext: context,
        viewport
      }).promise
    }

    render().catch(error => {
      if (!cancelled) {
        console.error('PDF rendering error:', error)
      }
    })

    return () => {
      cancelled = true
      loadingTask?.destroy()
    }
  }, [file, page])

  function getPoint(event) {
    const canvas = canvasRef.current
    if (!canvas) return null

    const bounds = canvas.getBoundingClientRect()

    return {
      x: Math.max(
        0,
        Math.min(1, (event.clientX - bounds.left) / bounds.width)
      ),
      y: Math.max(
        0,
        Math.min(1, (event.clientY - bounds.top) / bounds.height)
      )
    }
  }

  function getRectangle(id) {
    return rectangles.find(rect => rect.id === id)
  }

  function startInteraction(event) {
    if (!file || !renderSize.width) return

    const point = getPoint(event)
    if (!point) return

    const target = event.target.closest('[data-rect-id]')
    const rectId = target?.dataset.rectId

    if (rectId) {
      const rect = getRectangle(rectId)
      if (!rect) return

      event.preventDefault()
      event.stopPropagation()

      onRectangleSelect?.(rectId)

      const handle = event.target.dataset.handle || null

      setInteraction({
        type: handle ? 'resize' : 'move',
        id: rectId,
        handle,
        start: point,
        original: { ...rect }
      })

      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }

    if (mode !== 'reference' && mode !== 'field') return

    event.preventDefault()
    onRectangleSelect?.(null)

    setInteraction({
      type: 'draw',
      start: point
    })

    setDraft({
      xNorm: point.x,
      yNorm: point.y,
      widthNorm: 0,
      heightNorm: 0
    })

    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function moveInteraction(event) {
    if (!interaction) return

    const point = getPoint(event)
    if (!point) return

    const dx = point.x - interaction.start.x
    const dy = point.y - interaction.start.y

    if (interaction.type === 'draw') {
      setDraft({
        xNorm: Math.min(interaction.start.x, point.x),
        yNorm: Math.min(interaction.start.y, point.y),
        widthNorm: Math.abs(dx),
        heightNorm: Math.abs(dy)
      })
      return
    }

    const original = interaction.original
    let next = { ...original }

    if (interaction.type === 'move') {
      next.xNorm = Math.max(
        0,
        Math.min(1 - original.widthNorm, original.xNorm + dx)
      )

      next.yNorm = Math.max(
        0,
        Math.min(1 - original.heightNorm, original.yNorm + dy)
      )
    }

    if (interaction.type === 'resize') {
      let left = original.xNorm
      let top = original.yNorm
      let right = original.xNorm + original.widthNorm
      let bottom = original.yNorm + original.heightNorm

      const handle = interaction.handle

      if (handle.includes('w')) {
        left = Math.max(0, Math.min(right - 0.005, left + dx))
      }

      if (handle.includes('e')) {
        right = Math.min(1, Math.max(left + 0.005, right + dx))
      }

      if (handle.includes('n')) {
        top = Math.max(0, Math.min(bottom - 0.005, top + dy))
      }

      if (handle.includes('s')) {
        bottom = Math.min(1, Math.max(top + 0.005, bottom + dy))
      }

      next = {
        ...original,
        xNorm: left,
        yNorm: top,
        widthNorm: right - left,
        heightNorm: bottom - top
      }
    }

    onRectangleUpdate?.(interaction.id, next)
  }

  function endInteraction() {
    if (!interaction) return

    if (
      interaction.type === 'draw' &&
      draft &&
      draft.widthNorm > 0.003 &&
      draft.heightNorm > 0.003
    ) {
      onRectangleCreate?.({
        id: `rect-${Date.now()}`,
        page,
        ...draft
      })
    }

    setInteraction(null)
    setDraft(null)
  }

  function cancelInteraction() {
    setInteraction(null)
    setDraft(null)
  }

  function changePage(direction) {
    cancelInteraction()

    const pages = selectedPages.length
      ? selectedPages
      : Array.from({ length: pageCount }, (_, i) => i + 1)

    const currentIndex = pages.indexOf(page)
    const nextIndex = currentIndex + direction

    if (nextIndex >= 0 && nextIndex < pages.length) {
      onPageChange?.(pages[nextIndex])
    }
  }

  function rectangleStyle(rect) {
    return {
      position: 'absolute',
      left: `${rect.xNorm * 100}%`,
      top: `${rect.yNorm * 100}%`,
      width: `${rect.widthNorm * 100}%`,
      height: `${rect.heightNorm * 100}%`,
      boxSizing: 'border-box',
      border: rect.id === selectedRectangleId
        ? '2px solid #e05252'
        : '2px solid #2388df',
      background: 'rgba(35, 136, 223, 0.12)',
      cursor: 'move',
      touchAction: 'none'
    }
  }

  const visibleRectangles = rectangles.filter(
    rect => rect.page === page
  )

  return (
    <section className="viewer-panel">
      <div className="viewer-toolbar">
        <button
          disabled={!file || selectedPages.indexOf(page) <= 0}
          onClick={() => changePage(-1)}
        >
          Previous
        </button>

        <span>Page {file ? page : 0} / {pageCount}</span>

        <button
          disabled={
            !file ||
            selectedPages.length === 0 ||
            selectedPages.indexOf(page) === selectedPages.length - 1
          }
          onClick={() => changePage(1)}
        >
          Next
        </button>

        <span className="hint">
          {mode === 'reference'
            ? 'Draw a reference rectangle'
            : 'Draw a field rectangle. Drag existing rectangles to move them.'}
        </span>
      </div>

      {!file ? (
        <div className="empty-pdf">
          Upload a PDF to start configuring pages.
        </div>
      ) : (
        <div className="pdf-scroll">
          <div
            ref={wrapperRef}
            onPointerDown={startInteraction}
            onPointerMove={moveInteraction}
            onPointerUp={endInteraction}
            onPointerCancel={cancelInteraction}
            style={{
              position: 'relative',
              display: 'inline-block',
              maxWidth: '100%',
              touchAction: 'none',
              userSelect: 'none'
            }}
          >
            <canvas
              ref={canvasRef}
              style={{
                display: 'block',
                maxWidth: '100%',
                height: 'auto'
              }}
            />

            {visibleRectangles.map(rect => (
              <div
                key={rect.id}
                data-rect-id={rect.id}
                style={rectangleStyle(rect)}
              >
                <span
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: '-22px',
                    background: '#2388df',
                    color: '#fff',
                    fontSize: '11px',
                    padding: '2px 6px',
                    whiteSpace: 'nowrap',
                    pointerEvents: 'none'
                  }}
                >
                  {rect.name || rect.label || rect.type || 'Rectangle'}
                </span>

                {rect.id === selectedRectangleId &&
                  HANDLE_POSITIONS.map(([handle, left, top]) => (
                    <span
                      key={handle}
                      data-handle={handle}
                      style={{
                        position: 'absolute',
                        left,
                        top,
                        width: '10px',
                        height: '10px',
                        background: '#fff',
                        border: '1px solid #e05252',
                        borderRadius: '2px',
                        transform: 'translate(-50%, -50%)',
                        cursor: `${handle}-resize`,
                        touchAction: 'none'
                      }}
                    />
                  ))}
              </div>
            ))}

            {draft && (
              <div
                style={{
                  position: 'absolute',
                  left: `${draft.xNorm * 100}%`,
                  top: `${draft.yNorm * 100}%`,
                  width: `${draft.widthNorm * 100}%`,
                  height: `${draft.heightNorm * 100}%`,
                  border: '2px dashed #2388df',
                  background: 'rgba(35, 136, 223, 0.12)',
                  pointerEvents: 'none',
                  boxSizing: 'border-box'
                }}
              />
            )}
          </div>
        </div>
      )}
    </section>
  )
}
