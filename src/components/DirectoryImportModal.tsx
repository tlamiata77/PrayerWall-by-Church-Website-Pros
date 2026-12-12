import React, { useRef, useState } from 'react';
import { X, Upload, Download, CheckCircle2, AlertTriangle, Eye, EyeOff } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { DirectoryImportResult, directoryTemplateRows, downloadCsv, parseDirectoryCsv } from '../utils/directoryCsv';

interface Props {
  onClose: () => void;
}

/** Upload a directory spreadsheet (CSV): preview what will be added, then add it */
export const DirectoryImportModal: React.FC<Props> = ({ onClose }) => {
  const { importDirectoryListings, directory, currentChurchId, currentChurch } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<DirectoryImportResult | null>(null);
  const [updateExisting, setUpdateExisting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const existingNames = new Set(directory.filter((m) => m.churchId === currentChurchId).map((m) => m.name.trim().toLowerCase()));

  const readFile = async (file: File) => {
    setError(null);
    setDone(null);
    if (/\.xlsx?$/i.test(file.name)) {
      setParsed(null);
      setError('This is an Excel file. In Excel or Google Sheets choose File → Save As (or Download) → CSV, then upload that file.');
      return;
    }
    setFileName(file.name);
    setParsed(parseDirectoryCsv(await file.text()));
  };

  const listings = parsed?.listings || [];
  const matches = listings.filter((l) => existingNames.has(l.name.trim().toLowerCase())).length;
  const newCount = listings.length - matches;

  const runImport = async () => {
    setBusy(true);
    setError(null);
    const result = await importDirectoryListings(listings, { updateExisting });
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setDone(
      `Added ${result.added} ${result.added === 1 ? 'listing' : 'listings'}` +
        (result.updated ? ` and updated ${result.updated}` : '') +
        '. You can now add photos with Edit on each listing, and send invites.'
    );
    setParsed(null);
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-950/60 flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" aria-label="Upload directory">
      <div className="bg-white w-full sm:max-w-3xl max-h-[92vh] rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-stone-200">
          <h3 className="font-serif-church font-bold text-lg text-stone-900">Upload a directory spreadsheet</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 cursor-pointer" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto text-sm">
          <ol className="list-decimal pl-5 space-y-1 text-stone-600 text-xs sm:text-sm">
            <li>
              Download the{' '}
              <button
                type="button"
                onClick={() => downloadCsv(`${currentChurch.slug}-directory-template.csv`, directoryTemplateRows())}
                className="font-semibold underline underline-offset-2 text-stone-900 cursor-pointer"
              >
                directory template
              </button>{' '}
              and fill in one row per family or person (it opens in Excel or Google Sheets).
            </li>
            <li>Put <strong>Yes</strong> in the "Publish" columns for each phone or email they want shown. Anything else stays private.</li>
            <li>Save it as <strong>CSV</strong> and upload it here. You'll see everything before it's added.</li>
          </ol>

          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex items-center gap-1.5 px-4 py-2 bg-stone-900 hover:bg-stone-800 text-white rounded-xl font-semibold cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              {fileName ? 'Choose a different file' : 'Choose CSV file'}
            </button>
            <button
              type="button"
              onClick={() => downloadCsv(`${currentChurch.slug}-directory-template.csv`, directoryTemplateRows())}
              className="flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-stone-50 text-stone-700 border border-stone-200 rounded-xl font-semibold cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Template
            </button>
          </div>

          {error && <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{error}</p>}
          {done && (
            <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {done}
            </p>
          )}

          {parsed && (
            <div className="space-y-3">
              <p className="text-xs text-stone-600">
                <strong>{fileName}</strong>: {listings.length} {listings.length === 1 ? 'listing' : 'listings'} found
                {listings.length > 0 && ` (${newCount} new${matches ? `, ${matches} already in the directory` : ''})`}.
              </p>
              {parsed.problems.length > 0 && (
                <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 space-y-0.5">
                  <div className="font-semibold flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" />Check these</div>
                  {parsed.problems.slice(0, 12).map((p) => <div key={p}>{p}</div>)}
                  {parsed.problems.length > 12 && <div>…and {parsed.problems.length - 12} more</div>}
                </div>
              )}

              {listings.length > 0 && (
                <div className="border border-stone-200 rounded-xl overflow-x-auto max-h-[40vh]">
                  <table className="w-full text-xs">
                    <thead className="bg-stone-50 text-stone-500 text-left sticky top-0">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Name</th>
                        <th className="px-3 py-2 font-semibold">Adults & contact info</th>
                        <th className="px-3 py-2 font-semibold">Family members</th>
                        <th className="px-3 py-2 font-semibold"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {listings.map((l) => {
                        const exists = existingNames.has(l.name.trim().toLowerCase());
                        return (
                          <tr key={l.row} className="align-top">
                            <td className="px-3 py-2">
                              <div className="font-semibold text-stone-900">{l.name}</div>
                              {l.roleTitle && <div className="text-stone-500">{l.roleTitle}</div>}
                              {!l.isPublicInDirectory && <div className="text-purple-700 font-semibold">Hidden</div>}
                            </td>
                            <td className="px-3 py-2 space-y-1">
                              {l.contacts.map((c, i) => (
                                <div key={i}>
                                  {c.name && <div className="font-semibold text-stone-800">{c.name}</div>}
                                  {c.phone && (
                                    <div className="flex items-center gap-1 text-stone-600">
                                      {c.showPhone ? <Eye className="w-3 h-3 text-emerald-600" /> : <EyeOff className="w-3 h-3 text-stone-400" />}
                                      {c.phone}
                                    </div>
                                  )}
                                  {c.email && (
                                    <div className="flex items-center gap-1 text-stone-600 break-all">
                                      {c.showEmail ? <Eye className="w-3 h-3 text-emerald-600 shrink-0" /> : <EyeOff className="w-3 h-3 text-stone-400 shrink-0" />}
                                      {c.email}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </td>
                            <td className="px-3 py-2 text-stone-600">{l.familyMembers}</td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {exists ? (
                                <span className="text-amber-700 font-semibold">{updateExisting ? 'Will update' : 'Skip (exists)'}</span>
                              ) : (
                                <span className="text-emerald-700 font-semibold">New</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {listings.length > 0 && (
                <p className="text-[11px] text-stone-500 flex items-center gap-3 flex-wrap">
                  <span className="flex items-center gap-1"><Eye className="w-3 h-3 text-emerald-600" />published</span>
                  <span className="flex items-center gap-1"><EyeOff className="w-3 h-3 text-stone-400" />private (staff only)</span>
                </p>
              )}
              {matches > 0 && (
                <label className="flex items-start gap-2 text-xs text-stone-700 cursor-pointer">
                  <input type="checkbox" className="mt-0.5" checked={updateExisting} onChange={(e) => setUpdateExisting(e.target.checked)} />
                  <span>
                    Update the {matches} {matches === 1 ? 'listing' : 'listings'} already in the directory with the same name (photos are kept).
                    Untick to skip them.
                  </span>
                </label>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-stone-200 flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 text-sm font-semibold text-stone-600 hover:text-stone-900 cursor-pointer">
            {done ? 'Done' : 'Cancel'}
          </button>
          {parsed && listings.length > 0 && (
            <button
              onClick={runImport}
              disabled={busy || (newCount === 0 && !updateExisting)}
              className="flex items-center gap-1.5 px-5 py-2 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-4 h-4" />
              {busy ? 'Adding…' : `Add ${updateExisting ? listings.length : newCount} to the directory`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
