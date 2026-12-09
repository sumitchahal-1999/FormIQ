import { useMemo, useState } from 'react'
import PdfViewer from './PdfViewer'
import { saveTemplate, uploadPdf } from './api'

const DATA_TYPES = [
  ['text', 'Text'],
  ['number', 'Number'],
  ['alphabets', 'Alphabets only'],
  ['alphanumeric', 'Alphanumeric'],
  ['alphanumeric_special', 'Alphanumeric + special characters'],
  ['date', 'Date'],
  ['boolean', 'Yes / No'],
  ['custom', 'Custom']
]

const REFERENCE_TYPES = ['logo', 'heading', 'text', 'box', 'signature', 'table', 'other']

const emptyPageConfig = () => ({ referenceCount: 1, references: [], fields: [] })

const percent = value => Number((value * 100).toFixed(4))

// Convert page coordinates into coordinates relative to P1.
function relativeCoordinates(rect, anchor, isAnchor = false) {
  if (isAnchor) {
    return {
      x_percent: percent(rect.xNorm),
      y_percent: percent(rect.yNorm),
      width_percent: percent(rect.widthNorm),
      height_percent: percent(rect.heightNorm)
    }
  }

  return {
    x_percent: percent((rect.xNorm - anchor.xNorm) / anchor.widthNorm),
    y_percent: percent((rect.yNorm - anchor.yNorm) / anchor.heightNorm),
    width_percent: percent(rect.widthNorm / anchor.widthNorm),
    height_percent: percent(rect.heightNorm / anchor.heightNorm)
  }
}

export default function App() {
  const [file, setFile] = useState(null)
  const [uploaded, setUploaded] = useState(null)
  const [pageCount, setPageCount] = useState(0)
  const [requiredPageCount, setRequiredPageCount] = useState('')
  const [requiredPages, setRequiredPages] = useState([])
  const [page, setPage] = useState(1)
  const [pageConfigs, setPageConfigs] = useState({})
  const [pendingRectangle, setPendingRectangle] = useState(null)
  const [selectedRectangleId, setSelectedRectangleId] = useState(null)
  const [referenceName, setReferenceName] = useState('')
  const [referenceType, setReferenceType] = useState('logo')
  const [fieldName, setFieldName] = useState('')
  const [dataType, setDataType] = useState('text')
  const [templateName, setTemplateName] = useState('customer_form')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  const currentConfig = pageConfigs[page] || emptyPageConfig()
  const references = currentConfig.references
  const fields = currentConfig.fields
  const referencesComplete = references.length >= currentConfig.referenceCount
  const mode = referencesComplete ? 'field' : 'reference'

  const selectedRectangle =
    pendingRectangle?.id === selectedRectangleId
      ? pendingRectangle
      : [...references, ...fields].find(rect => rect.id === selectedRectangleId) || null

  const viewerRectangles = [
    ...references,
    ...fields,
    ...(pendingRectangle ? [pendingRectangle] : [])
  ]

  const allFields = useMemo(
    () => requiredPages.flatMap(pageNo =>
      (pageConfigs[pageNo]?.fields || []).map(field => ({ ...field, page: pageNo }))
    ),
    [requiredPages, pageConfigs]
  )

  const payload = useMemo(() => {
    const pages = {}

    requiredPages.forEach(pageNo => {
      const config = pageConfigs[pageNo] || emptyPageConfig()
      const anchor = config.references[0]
      const pageReferences = {}
      const pageFields = {}

      config.references.forEach((rect, index) => {
        pageReferences[rect.name] = {
          type: rect.type,
          ...(anchor ? relativeCoordinates(rect, anchor, index === 0) : {})
        }
      })

      config.fields.forEach(field => {
        pageFields[field.name] = {
          data_type: field.data_type || field.type,
          ...(anchor ? relativeCoordinates(field, anchor) : {})
        }
      })

      const count = config.referenceCount
      const alignmentMethod =
        count === 1 ? 'translation_only' :
        count === 2 ? 'similarity' :
        count === 3 ? 'affine' : 'homography'

      pages[`page${pageNo}`] = {
        page_number: pageNo,
        reference_count: count,
        alignment_method: alignmentMethod,
        references: pageReferences,
        fields: pageFields
      }
    })

    return {
      template_name: templateName.trim(),
      pdf_filename: uploaded?.original_filename || file?.name || '',
      total_pages: pageCount,
      required_pages: requiredPages,
      pages
    }
  }, [templateName, uploaded, file, pageCount, requiredPages, pageConfigs])

  function clearSelection() {
    setPendingRectangle(null)
    setSelectedRectangleId(null)
  }

  function updateCurrentPage(updater) {
    setPageConfigs(prev => ({
      ...prev,
      [page]: updater(prev[page] || emptyPageConfig())
    }))
  }

  function updateRectangle(id, changes) {
    if (pendingRectangle?.id === id) {
      setPendingRectangle(prev => ({ ...prev, ...changes }))
      return
    }

    const apply = rect => (rect.id === id ? { ...rect, ...changes } : rect)

    updateCurrentPage(config => ({
      ...config,
      references: config.references.map(apply),
      fields: config.fields.map(apply)
    }))
  }

  function createRectangle(rect) {
    const isReference = mode === 'reference'
    const newRect = {
      ...rect,
      kind: isReference ? 'reference' : 'field',
      name: isReference
        ? referenceName.trim() || `P${references.length + 1}`
        : fieldName.trim() || 'new_field',
      type: isReference ? referenceType : dataType,
      ...(!isReference && { data_type: dataType }),
      page
    }

    setPendingRectangle(newRect)
    setSelectedRectangleId(newRect.id)
    setStatus(`${isReference ? 'Reference' : 'Field'} rectangle drawn. Confirm it below.`)
  }

  function commitRectangle() {
    if (!pendingRectangle) {
      setStatus('Draw a rectangle first.')
      return
    }

    const isReference = pendingRectangle.kind === 'reference'
    const name = isReference
      ? referenceName.trim() || `P${references.length + 1}`
      : fieldName.trim()

    if (!name) {
      setStatus('Enter a field name.')
      return
    }

    const list = isReference ? references : fields

    if (list.some(rect => rect.name.toLowerCase() === name.toLowerCase())) {
      setStatus('A rectangle with this name already exists.')
      return
    }

    const savedRectangle = {
      ...pendingRectangle,
      name,
      type: isReference ? referenceType : dataType,
      ...(!isReference && { data_type: dataType })
    }
    const key = isReference ? 'references' : 'fields'

    updateCurrentPage(config => ({
      ...config,
      [key]: [...config[key], savedRectangle]
    }))
    clearSelection()

    if (isReference) {
      setReferenceName('')
      setStatus(`Reference ${name} saved.`)
    } else {
      setFieldName('')
      setDataType('text')
      setStatus(`Field "${name}" added to page ${page}.`)
    }
  }

  function deleteSelectedRectangle() {
    if (!selectedRectangleId) return

    if (pendingRectangle?.id === selectedRectangleId) {
      clearSelection()
      setStatus('Unsaved rectangle removed.')
      return
    }

    const keep = rect => rect.id !== selectedRectangleId

    updateCurrentPage(config => ({
      ...config,
      references: config.references.filter(keep),
      fields: config.fields.filter(keep)
    }))
    setSelectedRectangleId(null)
    setStatus('Rectangle deleted.')
  }

  function updateSelectedName(value) {
    if (selectedRectangle) updateRectangle(selectedRectangle.id, { name: value })
  }

  function updateSelectedType(value) {
    if (!selectedRectangle) return

    updateRectangle(selectedRectangle.id, {
      type: value,
      ...(selectedRectangle.kind === 'field' && { data_type: value })
    })
  }

  async function chooseFile(event) {
    const selected = event.target.files?.[0]
    if (!selected) return

    if (selected.type !== 'application/pdf' && !selected.name.toLowerCase().endsWith('.pdf')) {
      setStatus('Please select a PDF file.')
      return
    }

    setFile(selected)
    setUploaded(null)
    setPageCount(0)
    setRequiredPageCount('')
    setRequiredPages([])
    setPage(1)
    setPageConfigs({})
    clearSelection()
    setReferenceName('')
    setFieldName('')
    setStatus('Reading PDF page count...')

    try {
      setUploaded(await uploadPdf(selected))
    } catch (error) {
      setStatus(`Backend upload warning: ${error.message}. Local PDF preview can still work.`)
    }
  }

  function onPageCountDetected(count) {
    if (pageCount === count) return

    setPageCount(count)
    setRequiredPageCount(String(count))
    setRequiredPages(Array.from({ length: count }, (_, i) => i + 1))
    setPage(1)
  }

  function setRequiredCount(value) {
    const count = Math.max(0, Math.min(pageCount, Number(value) || 0))
    setRequiredPageCount(value)
    setRequiredPages(prev => prev.slice(0, count))
  }

  function toggleRequiredPage(pageNo) {
    const next = requiredPages.includes(pageNo)
      ? requiredPages.filter(n => n !== pageNo)
      : [...requiredPages, pageNo].sort((a, b) => a - b)

    setRequiredPages(next)
    setRequiredPageCount(String(next.length))

    if (!next.includes(page)) {
      setPage(next[0] || 1)
      clearSelection()
    }

    setStatus(`Selected pages: ${next.join(', ') || 'None'}`)
  }

  function beginPageSetup(pageNo) {
    setPage(pageNo)
    clearSelection()
    setStatus(`Configuring PDF page ${pageNo}.`)
  }

  function changeReferenceCount(value) {
    const count = Math.max(1, Math.min(10, Number(value) || 1))

    updateCurrentPage(config => ({
      ...config,
      referenceCount: count,
      references: config.references.slice(0, count)
    }))
    clearSelection()
  }

  function validateTemplate() {
  if (!file || !pageCount) {
    return 'Please upload a valid PDF first.'
  }

  if (!requiredPageCount || Number(requiredPageCount) < 1) {
    return 'Please enter the required page count.'
  }

  if (requiredPages.length !== Number(requiredPageCount)) {
    return `Please select exactly ${requiredPageCount} pages.`
  }

  const issues = []

  for (const pageNo of requiredPages) {
    const config = pageConfigs[pageNo]

    if (!config || config.references.length < 1) {
      issues.push(`Page ${pageNo}: Add at least one reference rectangle.`)
      continue
    }

    if (config.references.length !== config.referenceCount) {
      issues.push(`Page ${pageNo}: Complete all reference rectangles.`)
    }

    if (!config.fields.length) {
      issues.push(`Page ${pageNo}: Add at least one field.`)
    }
  }

  if (!templateName.trim()) {
    issues.push('Please enter a template name.')
  }

  return issues.length ? issues.join('\n') : ''
}

  async function save() {
  alert('Save function started')

  const validation = validateTemplate()
  alert(validation || 'Validation passed!')
  if (validation) {
    setStatus(validation)
    return
  }

  setBusy(true)
  setStatus('')

  try {
    const result = await saveTemplate(payload)
    console.log('Calling saveTemplate API now', payload)
    setStatus(`Template saved successfully! ID: ${result.template_id}`)
  } catch (error) {
    setStatus(`Save failed: ${error.message}`)
  } finally {
    setBusy(false)
  }
}

  const pageIsRequired = requiredPages.includes(page)

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <div className="eyebrow">BANKING AUTOMATION · FORM SETUP</div>
          <h1>PDF Form Builder</h1>
          <p>Configure page anchors, reference rectangles and fields.</p>
        </div>

        <div className="top-actions">
         <button
  type="button"
  onClick={() => {
    console.log('Save function called')
    save()
  }}
  disabled={busy}
>
  {busy ? 'Saving...' : 'Save Template'}
</button>


        </div>
      </header>

      <div className="workspace">
        <section className="main-column">
          {file && pageCount === 0 && (
            <div style={{ display: 'none' }}>
              <PdfViewer file={file} page={page} onPageCount={onPageCountDetected} />
            </div>
          )}

          <div className="card upload-card">
            <div>
              <h2>1. Upload reference PDF</h2>
              <p>Select the original blank banking form.</p>
            </div>

            <label className="upload-button">
              Choose PDF
              <input type="file" accept="application/pdf,.pdf" onChange={chooseFile} />
            </label>

            {file && <span className="file-name">{file.name}</span>}
            {pageCount > 0 && <span className="file-name">{pageCount} total pages</span>}
          </div>

          {pageCount > 0 && (
            <div className="card">
              <h2>2. Choose pages for this template</h2>
              <p className="muted">
                All pages are selected by default. Deselect pages you don't need.
              </p>

              <label className="form-label">How many pages are required?</label>
              <input
                className="full-input"
                type="number"
                min="1"
                max={pageCount}
                value={requiredPageCount}
                onChange={e => setRequiredCount(e.target.value)}
              />

              {Number(requiredPageCount) > 0 && (
                <div className="page-picker-grid">
                  {Array.from({ length: pageCount }, (_, i) => i + 1).map(pageNo => (
                    <label className="page-choice" key={pageNo}>
                      <input
                        type="checkbox"
                        checked={requiredPages.includes(pageNo)}
                        onChange={() => toggleRequiredPage(pageNo)}
                      />
                      Page {pageNo}
                    </label>
                  ))}
                </div>
              )}

              <p className="muted">
                {requiredPages.length} of {requiredPageCount || 0} required pages selected.
              </p>
              <p className="muted">Selected pages: {requiredPages.join(', ') || 'None'}</p>
            </div>
          )}

          {pageIsRequired && (
            <div className="card pdf-card">
              <div className="section-heading">
                <div>
                  <h2>3. Configure page {page}</h2>
                  <p>
                    {mode === 'reference'
                      ? `Draw reference rectangle ${references.length + 1}. P1 is the main anchor.`
                      : 'Draw rectangles around the fields.'}
                  </p>
                </div>
                <span className="count">
                  {mode === 'reference' ? 'Reference mode' : 'Field mode'}
                </span>
              </div>

              <div className="page-navigation">
                <label className="form-label" htmlFor="page-select">Required page</label>
                <select
                  id="page-select"
                  value={page}
                  onChange={e => beginPageSetup(Number(e.target.value))}
                >
                  {requiredPages.map(pageNo => (
                    <option key={pageNo} value={pageNo}>PDF page {pageNo}</option>
                  ))}
                </select>
              </div>

              <PdfViewer
                file={file}
                page={page}
                onPageChange={setPage}
                onPageCount={onPageCountDetected}
                selectedPages={requiredPages}
                mode={mode}
                rectangles={viewerRectangles}
                selectedRectangleId={selectedRectangleId}
                onRectangleCreate={createRectangle}
                onRectangleUpdate={updateRectangle}
                onRectangleSelect={setSelectedRectangleId}
              />
            </div>
          )}
        </section>

        <aside className="side-column">
          {pageIsRequired && (
            <>
              <div className="card">
                <h2>4. Reference rectangles · Page {page}</h2>
                <p className="muted">
                  P1 is the main anchor. All other references and fields will be
                  measured relative to P1.
                </p>

                <label className="form-label">Number of reference rectangles</label>
                <select
                  className="full-input"
                  value={currentConfig.referenceCount}
                  onChange={e => changeReferenceCount(e.target.value)}
                >
                  {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
                    <option key={n} value={n}>
                      {n} reference rectangle{n > 1 ? 's' : ''}
                    </option>
                  ))}
                </select>

                <div className="field-list">
                  {Array.from({ length: currentConfig.referenceCount }, (_, i) => {
                    const rect = references[i]

                    return (
                      <div className="field-row" key={i}>
                        <div>
                          <strong>{rect?.name || `P${i + 1}`}</strong>
                          <small>
                            {rect
                              ? `${rect.type} · X ${(rect.xNorm * 100).toFixed(2)}% · Y ${(rect.yNorm * 100).toFixed(2)}%`
                              : 'Not drawn yet'}
                          </small>
                        </div>
                        {rect && (
                          <button
                            className="secondary"
                            onClick={() => setSelectedRectangleId(rect.id)}
                          >
                            Edit
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>

                {mode === 'reference' && (
                  <>
                    <label className="form-label">Reference name</label>
                    <input
                      className="full-input"
                      value={referenceName}
                      onChange={e => setReferenceName(e.target.value)}
                      placeholder={`P${references.length + 1}`}
                    />

                    <label className="form-label">Reference type</label>
                    <select
                      className="full-input"
                      value={referenceType}
                      onChange={e => setReferenceType(e.target.value)}
                    >
                      {REFERENCE_TYPES.map(type => (
                        <option key={type} value={type}>{type}</option>
                      ))}
                    </select>

                    <p className="muted">
                      Draw the reference rectangle on the PDF, then confirm it.
                    </p>

                    {pendingRectangle?.kind === 'reference' && (
                      <button onClick={commitRectangle}>Save reference rectangle</button>
                    )}
                  </>
                )}

                <div className="selection-info">
                  <strong>
                    {references.length}/{currentConfig.referenceCount} references saved
                  </strong>
                  <span>
                    {referencesComplete
                      ? 'You can now define fields.'
                      : `Next reference: P${references.length + 1}`}
                  </span>
                </div>
              </div>

              <div className="card">
                <h2>5. Define field</h2>

                {!referencesComplete ? (
                  <div className="selection-placeholder">
                    Complete the reference rectangles first.
                  </div>
                ) : (
                  <>
                    <label className="form-label">Field name</label>
                    <input
                      className="full-input"
                      value={fieldName}
                      onChange={e => setFieldName(e.target.value)}
                      placeholder="e.g. customer_name"
                    />

                    <label className="form-label">Expected data type</label>
                    <select
                      className="full-input"
                      value={dataType}
                      onChange={e => setDataType(e.target.value)}
                    >
                      {DATA_TYPES.map(([value, label]) => (
                        <option value={value} key={value}>{label}</option>
                      ))}
                    </select>

                    {pendingRectangle?.kind === 'field' && (
                      <div className="selection-info">
                        <strong>Field rectangle drawn</strong>
                        <span>
                          X {(pendingRectangle.xNorm * 100).toFixed(2)}% · Y{' '}
                          {(pendingRectangle.yNorm * 100).toFixed(2)}%
                        </span>
                        <span>
                          W {(pendingRectangle.widthNorm * 100).toFixed(2)}% · H{' '}
                          {(pendingRectangle.heightNorm * 100).toFixed(2)}%
                        </span>
                        <button onClick={commitRectangle}>Add field</button>
                      </div>
                    )}

                    {!pendingRectangle && (
                      <div className="selection-placeholder">
                        Draw a field rectangle on the PDF.
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="card">
                <h2>Edit selected rectangle</h2>

                {!selectedRectangle ? (
                  <p className="muted">
                    Select a rectangle on the PDF or from the lists to edit it.
                  </p>
                ) : (
                  <>
                    <p className="muted">
                      {selectedRectangle.kind === 'reference'
                        ? 'Reference rectangle'
                        : 'Field rectangle'}
                    </p>

                    <label className="form-label">Name</label>
                    <input
                      className="full-input"
                      value={selectedRectangle.name || ''}
                      onChange={e => updateSelectedName(e.target.value)}
                    />

                    <label className="form-label">Type</label>
                    <select
                      className="full-input"
                      value={
                        selectedRectangle.kind === 'field'
                          ? selectedRectangle.data_type || selectedRectangle.type
                          : selectedRectangle.type
                      }
                      onChange={e => updateSelectedType(e.target.value)}
                    >
                      {(selectedRectangle.kind === 'field'
                        ? DATA_TYPES
                        : REFERENCE_TYPES.map(type => [type, type])
                      ).map(([value, label]) => (
                        <option value={value} key={value}>{label}</option>
                      ))}
                    </select>

                    <div className="selection-info">
                      <span>
                        X: {(selectedRectangle.xNorm * 100).toFixed(2)}% · Y:{' '}
                        {(selectedRectangle.yNorm * 100).toFixed(2)}%
                      </span>
                      <span>
                        W: {(selectedRectangle.widthNorm * 100).toFixed(2)}% · H:{' '}
                        {(selectedRectangle.heightNorm * 100).toFixed(2)}%
                      </span>
                      <span>Drag the rectangle to move it. Drag a handle to resize.</span>
                    </div>

                    <button className="remove" onClick={deleteSelectedRectangle}>
                      Delete rectangle
                    </button>
                  </>
                )}
              </div>

              <div className="card fields-card">
                <div className="fields-heading">
                  <h2>Fields on page {page}</h2>
                  <span className="count">{fields.length}</span>
                </div>

                {fields.length === 0 ? (
                  <p className="muted">No fields added yet.</p>
                ) : (
                  <div className="field-list">
                    {fields.map(field => (
                      <div className="field-row" key={field.id}>
                        <div>
                          <strong>{field.name}</strong>
                          <small>{field.data_type}</small>
                        </div>
                        <button
                          className="secondary"
                          onClick={() => setSelectedRectangleId(field.id)}
                        >
                          Edit
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          <div className="card">
            <h2>6. Template details</h2>

            <label className="form-label">Template name</label>
            <input
              className="full-input"
              value={templateName}
              onChange={e => setTemplateName(e.target.value)}
              placeholder="customer_form"
            />

            <p className="muted">Selected pages: {requiredPages.join(', ') || 'None'}</p>
            <p className="muted">Total fields: {allFields.length}</p>
          </div>

          {status && <div className="status">{status}</div>}
        </aside>
      </div>

      <footer>
        P1 is stored relative to the PDF page. All other references and field
        rectangles are stored as percentages relative to P1.
      </footer>
    </main>
  )
}