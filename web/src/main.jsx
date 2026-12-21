import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { readableText } from './contrast.js';
import './styles.css';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const COLOR_COUNT = 5;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

async function readError(response, fallback) {
  if (response.headers.get('content-type')?.includes('application/json')) {
    const body = await response.json().catch(() => null);
    if (typeof body?.error === 'string') return body.error;
  }
  return fallback;
}

function App() {
  const [image, setImage] = useState(null);
  const [colors, setColors] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [copied, setCopied] = useState(false);
  const request = useRef(null);

  useEffect(() => {
    if (image) return () => URL.revokeObjectURL(image.url);
  }, [image]);

  useEffect(() => () => request.current?.abort(), []);

  async function extract(file) {
    if (!file) return;
    const supportedType = ['image/jpeg', 'image/png'].includes(file.type)
      || ((!file.type || file.type === 'application/octet-stream') && /\.(jpe?g|png)$/i.test(file.name));
    if (!supportedType || file.size > MAX_IMAGE_BYTES) {
      setUploadError('Choose a JPG or PNG image up to 5 MB.');
      return;
    }

    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setImage({ name: file.name, url: URL.createObjectURL(file) });
    setColors([]);
    setExtracting(true);
    setDownloading(false);
    setUploadError('');
    setActionError('');
    setCopied(false);

    const form = new FormData();
    form.append('image', file);

    try {
      const response = await fetch('/api/extract', { method: 'POST', body: form, signal: controller.signal });
      if (!response.ok) throw new Error(await readError(response, 'Could not extract colors. Try again.'));

      const { colors: palette } = await response.json();
      if (!Array.isArray(palette) || palette.length !== COLOR_COUNT || !palette.every((color) => HEX_COLOR.test(color))) {
        throw new Error('The API did not return five hex colors.');
      }
      if (!controller.signal.aborted) setColors(palette);
    } catch (error) {
      if (!controller.signal.aborted) setUploadError(error.message);
    } finally {
      if (!controller.signal.aborted) setExtracting(false);
    }
  }

  async function copyCss() {
    const { signal } = request.current;
    const variables = colors.map((color, index) => `  --color-${index + 1}: ${color};`);
    setCopied(false);
    setActionError('');
    try {
      await navigator.clipboard.writeText([':root {', ...variables, '}'].join('\n'));
      if (!signal.aborted) setCopied(true);
    } catch {
      if (!signal.aborted) setActionError('Could not copy CSS. Check your browser clipboard permissions.');
    }
  }

  async function downloadPng() {
    const { signal } = request.current;
    setDownloading(true);
    setActionError('');

    try {
      const response = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ colors }),
        signal,
      });
      if (response.status === 404) throw new Error('PNG export is unavailable on the API server.');
      if (!response.ok) throw new Error(await readError(response, 'Could not download the PNG. Try again.'));
      if (response.headers.get('content-type')?.split(';')[0] !== 'image/png') {
        throw new Error('The API did not return a PNG file.');
      }

      const png = await response.blob();
      if (signal.aborted) return;
      const url = URL.createObjectURL(png);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'palette.png';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      if (!signal.aborted) setActionError(error.message);
    } finally {
      if (!signal.aborted) setDownloading(false);
    }
  }

  const hasPalette = colors.length === COLOR_COUNT;

  return (
    <div className="workspace">
      <header className="site-header">
        <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></span>
        <span>Palette</span>
      </header>

      <main>
        <div className="page-heading">
          <h1>Image palette</h1>
          <p>Find the five main colors in an image.</p>
        </div>

        <div className="panels">
          <section className="panel upload-panel" aria-labelledby="upload-heading">
            <h2 id="upload-heading">Source image</h2>
            <label
              className={`drop-zone${dragging ? ' is-dragging' : ''}${image ? ' has-image' : ''}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                void extract(event.dataTransfer.files[0]);
              }}
            >
              <input
                className="visually-hidden"
                type="file"
                accept="image/jpeg,image/png,.jpg,.jpeg,.png"
                aria-label={image ? 'Replace image' : 'Upload image'}
                aria-describedby="upload-hint"
                onChange={(event) => {
                  void extract(event.currentTarget.files[0]);
                  event.currentTarget.value = '';
                }}
              />
              {image ? (
                <img className="preview" src={image.url} alt="Uploaded image" />
              ) : (
                <span className="upload-icon" aria-hidden="true"><i /></span>
              )}
              <span className="file-action">{image ? 'Replace image' : 'Choose an image'}</span>
              <span className="drop-hint" id="upload-hint">
                {image ? image.name : 'or drag and drop a JPG or PNG up to 5 MB'}
              </span>
            </label>
            {uploadError && <p className="message error" role="alert">{uploadError}</p>}
          </section>

          <section className="panel palette-panel" aria-labelledby="palette-heading" aria-busy={extracting}>
            <h2 id="palette-heading">Your palette</h2>
            {hasPalette ? (
              <ul className="swatches" aria-label="Extracted colors">
                {colors.map((color, index) => {
                  const text = readableText(color);
                  return (
                    <li className="swatch" key={index}>
                      <div className="swatch-color" style={{ backgroundColor: color, color: text.color }}>
                        <span>{text.name}<span className="visually-hidden"> text is more readable, contrast ratio</span></span>
                        {' '}
                        <span>{text.ratio.toFixed(2)}:1</span>
                      </div>
                      <span className="hex">{color.toUpperCase()}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="empty-palette">
                <div className="empty-swatches" aria-hidden="true"><i /><i /><i /><i /><i /></div>
                <p role="status">{extracting ? 'Extracting colors…' : 'Your swatches will appear here.'}</p>
              </div>
            )}

            <div className="actions">
              <button className="button button-secondary" type="button" disabled={!hasPalette} onClick={copyCss}>
                {copied ? 'Copied CSS' : 'Copy CSS'}
              </button>
              <button className="button button-primary" type="button" disabled={!hasPalette || downloading} onClick={downloadPng}>
                {downloading ? 'Downloading…' : 'Download PNG'}
              </button>
            </div>
            <span className="visually-hidden" role="status">{copied ? 'CSS copied to clipboard.' : ''}</span>
            {actionError && <p className="message error" role="alert">{actionError}</p>}
          </section>
        </div>
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
