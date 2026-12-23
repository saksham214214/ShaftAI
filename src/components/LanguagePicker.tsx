import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, Sparkles, X } from 'lucide-react';
import {
  DETECT_LANGUAGE_OPTION,
  TRANSLATE_LANGUAGES,
  findLanguageByCode,
  type TranslateLanguage,
} from '../data/languages';

interface LanguagePickerProps {
  value: string;
  onChange: (code: string) => void;
  allowAuto?: boolean;
  label?: string;
}

export const LanguagePicker: React.FC<LanguagePickerProps> = ({
  value,
  onChange,
  allowAuto = false,
  label,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const selected = useMemo(() => {
    return (
      findLanguageByCode(value) ||
      (allowAuto ? DETECT_LANGUAGE_OPTION : TRANSLATE_LANGUAGES[0])
    );
  }, [value, allowAuto]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => searchInputRef.current?.focus(), 40);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base: TranslateLanguage[] = allowAuto
      ? [DETECT_LANGUAGE_OPTION, ...TRANSLATE_LANGUAGES]
      : TRANSLATE_LANGUAGES;
    if (!q) return base;
    return base.filter(
      (lang) =>
        lang.name.toLowerCase().includes(q) ||
        lang.nativeName.toLowerCase().includes(q) ||
        lang.code.toLowerCase().includes(q)
    );
  }, [query, allowAuto]);

  const popularList = useMemo(
    () => TRANSLATE_LANGUAGES.filter((l) => l.popular),
    []
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={label ? `${label}: ${selected.name}` : selected.name}
        className="inline-flex items-center justify-between gap-2 min-h-[44px] px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-300 hover:border-blue-500 rounded-xl text-xs sm:text-sm font-medium text-slate-900 transition-colors cursor-pointer min-w-0 max-w-full"
      >
        <span className="truncate">{selected.name}</span>
        <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[70] bg-slate-900/40 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-2xl bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[85dvh] overflow-hidden"
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900">
                  {label || 'Choose Language'}
                </h3>
                <p className="text-xs text-slate-500">
                  {TRANSLATE_LANGUAGES.length} supported languages
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close language list"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 sm:p-4 border-b border-slate-200 bg-slate-50 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search language (e.g. Hindi, Spanish, Arabic, Swahili, Urdu...)"
                  className="w-full min-h-[44px] pl-10 pr-9 py-2 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {!query.trim() && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {allowAuto && (
                    <button
                      type="button"
                      onClick={() => {
                        onChange('auto');
                        setOpen(false);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 cursor-pointer ${
                        value === 'auto'
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-blue-400'
                      }`}
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Detect Language</span>
                    </button>
                  )}
                  {popularList.slice(0, 10).map((lang) => (
                    <button
                      key={lang.code}
                      type="button"
                      onClick={() => {
                        onChange(lang.code);
                        setOpen(false);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 cursor-pointer ${
                        value === lang.code
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-blue-400'
                      }`}
                    >
                      {lang.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-3 sm:p-4">
              {filtered.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  No language matched "{query}". Try typing the English or native name.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5">
                  {filtered.map((lang) => {
                    const isSelected = value === lang.code;
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        onClick={() => {
                          onChange(lang.code);
                          setOpen(false);
                        }}
                        className={`min-h-[44px] px-3 py-2 rounded-xl text-left flex items-center justify-between gap-2 border transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50 border-blue-300 text-blue-900'
                            : 'bg-white border-transparent hover:bg-slate-50 hover:border-slate-200 text-slate-800'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-medium truncate">
                            {lang.name}
                          </div>
                          {lang.nativeName !== lang.name && (
                            <div className="text-[11px] text-slate-500 truncate">
                              {lang.nativeName}
                            </div>
                          )}
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-blue-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
