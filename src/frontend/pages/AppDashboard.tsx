"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { motion } from "framer-motion";
import { Search, ArrowUpDown, Plus, Database, X, TrendingDown, Download } from "lucide-react";

interface Product { name: string; price: string; link: string; marketplace: string; rating: number; category: string; image?: string; }
interface PriceChange { name: string; link: string; oldPrice: string; newPrice: string; discountPct: number; discountAbs: number; marketplace: string; detectedAt: string; }
interface LogEntry { timestamp: string; message: string; type: string; }

function authHeaders(): Record<string, string> {
  const token = localStorage.getItem("token");
  return token ? { Authorization: "Bearer " + token } : {};
}

export default function AppPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [priceChanges, setPriceChanges] = useState<PriceChange[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("");
  const [parseUrl, setParseUrl] = useState("");
  const [parsing, setParsing] = useState(false);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showDbModal, setShowDbModal] = useState(false);
  const [addUrl, setAddUrl] = useState("");
  const [addCategory, setAddCategory] = useState("");
  const [dbRows, setDbRows] = useState<any[]>([]);
  const [mobileTab, setMobileTab] = useState<"center" | "left" | "right">("center");
  const [userProfile, setUserProfile] = useState<{ login: string; plan: string; planFrom: string; planUntil: string; createdAt: string } | null>(null);
  const searchTimeout = useRef<any>(null);

  // Toast
  const [toasts, setToasts] = useState<{ id: number; msg: string; type: string }[]>([]);
  const toastId = useRef(0);
  function showToast(msg: string, type = "info") {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, msg, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }

  // Load products
  const loadProducts = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (sort) params.set("sort", sort);
      const r = await fetch("/api/products?" + params.toString(), { headers: authHeaders() });
      const d = await r.json();
      if (d.products) setProducts(d.products);
    } catch {}
  }, [search, sort]);

  // Load logs
  const loadLogs = useCallback(async () => {
    try {
      const r = await fetch("/api/logs", { headers: authHeaders() });
      const d = await r.json();
      setLogs(d);
    } catch {}
  }, []);

  // Load price changes
  const loadPriceChanges = useCallback(async () => {
    try {
      const r = await fetch("/api/price-changes", { headers: authHeaders() });
      const d = await r.json();
      setPriceChanges(d);
    } catch {}
  }, []);

  useEffect(() => { loadProducts(); loadLogs(); loadPriceChanges(); }, []);
  useEffect(() => { loadProducts(); }, [search, sort]);

  // Load user profile
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (token) {
      fetch("/api/auth/me", { headers: { Authorization: "Bearer " + token } })
        .then((r) => r.json())
        .then((d) => { if (d.login) setUserProfile(d); })
        .catch(() => {});
    }
  }, []);

  // WebSocket
  useEffect(() => {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(proto + "://" + location.host);
    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.type === "products" && msg.data?.products) { setProducts(msg.data.products); }
        if (msg.type === "product-added") { loadProducts(); }
      } catch {}
    };
    return () => ws.close();
  }, []);

  // Parse
  async function startParse() {
    if (!parseUrl.trim()) { showToast("Вставьте ссылку на категорию", "error"); return; }
    setParsing(true);
    try {
      const r = await fetch("/api/parse", { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify({ url: parseUrl }) });
      const d = await r.json();
      if (d.error) showToast(d.error, "error");
      if (d.products?.length) { setProducts(d.products); showToast(`Получено ${d.products.length} товаров`, "success"); }
      if (d.priceChanges?.length) { setPriceChanges(d.priceChanges); showToast(`Обнаружено ${d.priceChanges.length} изменений цен`, "success"); }
      loadLogs();
    } catch (e: any) { showToast("Ошибка: " + e.message, "error"); }
    setParsing(false);
  }

  // Refresh
  async function refreshMarketplace(mp: string) {
    setRefreshing(mp);
    try {
      const r = await fetch("/api/refresh", { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify({ marketplace: mp }) });
      const d = await r.json();
      if (d.error) showToast(d.error, "error");
      if (d.products?.length) { setProducts(d.products); showToast(`Актуализировано ${d.products.length} товаров (${mp})`, "success"); }
      if (d.priceChanges?.length) { setPriceChanges(d.priceChanges); }
      loadLogs();
    } catch (e: any) { showToast("Ошибка: " + e.message, "error"); }
    setRefreshing(null);
  }

  // Add product
  async function submitAddProduct() {
    if (!addUrl.trim()) { showToast("Вставьте ссылку", "error"); return; }
    try {
      const r = await fetch("/api/products/add", { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify({ url: addUrl, category: addCategory }) });
      const d = await r.json();
      if (d.error) showToast(d.error, "error");
      if (d.ok) { showToast("Товар добавлен", "success"); setShowAddModal(false); setAddUrl(""); setAddCategory(""); loadProducts(); }
    } catch (e: any) { showToast("Ошибка: " + e.message, "error"); }
  }

  // DB
  async function loadDbRows() {
    try {
      const r = await fetch("/api/db/rows", { headers: authHeaders() });
      const d = await r.json();
      setDbRows(d);
    } catch { showToast("Ошибка загрузки БД", "error"); }
  }
  async function deleteDbRow(id: number) {
    if (!confirm("Удалить товар #" + id + "?")) return;
      try { await fetch("/api/db/rows/" + id, { method: "DELETE", headers: authHeaders() }); showToast("Удалено", "success"); loadDbRows(); loadProducts(); } catch { showToast("Ошибка", "error"); }
  }

  // Sort
  function toggleSort() {
    const next = !sort ? "price_asc" : sort === "price_asc" ? "price_desc" : "";
    setSort(next);
  }
  const sortLabel = sort === "price_asc" ? "Цена ↑" : sort === "price_desc" ? "Цена ↓" : "Сортировка";

  function onSearch(v: string) {
    clearTimeout(searchTimeout.current);
    searchTimeout.current = setTimeout(() => setSearch(v), 300);
  }

  async function exportToExcel() {
    const XLSX = await import("xlsx");
    const rows = products.map((p) => ({
      "Товар": p.name,
      "Цена (₽)": parseInt(p.price.replace(/[^\d]/g, "")) || 0,
      "Маркетплейс": p.marketplace,
      "Ссылка": p.link,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [
      { wch: 50 },
      { wch: 12 },
      { wch: 15 },
      { wch: 60 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Товары");
    XLSX.writeFile(wb, `devskidka_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast("Экспорт завершён", "success");
  }

  const mpClass = (mp: string) => {
    const m = (mp || "").toLowerCase();
    return m.includes("wildberries") ? "wb" : m.includes("ozon") ? "ozon" : m.includes("avito") ? "avito" : "wb";
  };
  const mpLabel = (mp: string) => {
    const m = (mp || "").toLowerCase();
    return m.includes("wildberries") ? "WB" : m.includes("ozon") ? "Ozon" : m.includes("avito") ? "Avito" : mp;
  };
  const mpColor = (mp: string) => {
    const c = mpClass(mp);
    return c === "wb" ? "bg-orange-500" : c === "ozon" ? "bg-blue-600" : c === "avito" ? "bg-emerald-600" : "bg-neutral-500";
  };

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-950 flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-white border-b border-neutral-200 px-4 py-3 flex items-center gap-3">
        <a href="/" className="text-sm font-semibold text-neutral-500 hover:text-neutral-950:text-white transition-colors whitespace-nowrap">← DEVSKIDKA</a>
        <div className="flex-1 flex gap-2 max-w-2xl">
          <input type="text" value={parseUrl} onChange={(e) => setParseUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && startParse()} placeholder="Вставьте ссылку на категорию маркетплейса..." className="flex-1 px-3 py-2 rounded-lg border border-neutral-200 bg-neutral-50 text-sm outline-none focus:border-neutral-950:border-white transition-colors" spellCheck={false} />
          <button onClick={startParse} disabled={parsing} className="px-4 py-2 rounded-lg bg-neutral-950 text-white text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50 whitespace-nowrap">{parsing ? "Парсинг..." : "Начать"}</button>
        </div>
        <div className="flex gap-1.5">
          {(["wildberries", "ozon", "avito"] as const).map((mp) => (
            <button key={mp} onClick={() => refreshMarketplace(mp)} disabled={refreshing === mp} className={`px-3 py-1.5 rounded-lg text-xs font-semibold text-white transition-all disabled:opacity-50 ${mpColor(mp)}`}>
              {refreshing === mp ? "..." : mpLabel(mp)}
            </button>
          ))}
        </div>
        {userProfile && (
          <div className="flex items-center gap-3 ml-auto">
            <div className="text-right">
              <div className="text-xs font-medium text-neutral-950">{userProfile.login}</div>
              <div className="text-[10px] text-neutral-400">
                {userProfile.plan === "full" && userProfile.planUntil
                  ? `Full до ${new Date(userProfile.planUntil).toLocaleDateString("ru-RU")}`
                  : userProfile.plan === "free" && userProfile.planUntil
                    ? `Free · ${Math.max(0, Math.ceil((new Date(userProfile.planUntil).getTime() - Date.now()) / 86400000))} дн.`
                    : "Free"}
              </div>
            </div>
            {userProfile.plan === "full" && (
              <button onClick={exportToExcel} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-200 text-xs font-medium hover:border-neutral-950 transition-colors">
                <Download className="h-3.5 w-3.5" /> Excel
              </button>
            )}
          </div>
        )}
      </header>

      {/* Toolbar */}
      <div className="bg-white border-b border-neutral-200 px-4 py-2.5 flex items-center gap-3">
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
          <input type="text" onChange={(e) => onSearch(e.target.value)} placeholder="Поиск товаров..." className="w-full pl-9 pr-3 py-2 rounded-lg border border-neutral-200 bg-neutral-50 text-sm outline-none focus:border-neutral-950:border-white transition-colors" />
        </div>
        <button onClick={toggleSort} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-neutral-200 text-sm font-medium hover:border-neutral-950:border-white transition-colors">
          <ArrowUpDown className="h-3.5 w-3.5" />
          {sortLabel}
        </button>
        <button onClick={() => setShowAddModal(true)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-neutral-200 text-sm font-medium hover:border-neutral-950:border-white transition-colors">
          <Plus className="h-3.5 w-3.5" /> Товар
        </button>
        <button onClick={() => { setShowDbModal(true); loadDbRows(); }} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-neutral-200 text-sm font-medium text-neutral-500 hover:border-neutral-950:border-white transition-colors">
          <Database className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Mobile tabs */}
      <div className="md:hidden flex gap-1.5 px-4 py-2 bg-white border-b border-neutral-200">
        {(["center", "left", "right"] as const).map((tab) => (
          <button key={tab} onClick={() => setMobileTab(tab)} className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${mobileTab === tab ? "bg-neutral-950 text-white" : "border border-neutral-200 text-neutral-500"}`}>
            {tab === "center" ? `Товары ${products.length}` : tab === "left" ? `Скидки ${priceChanges.length}` : "Логи"}
          </button>
        ))}
      </div>

      {/* Layout */}
      <div className="flex-1 grid grid-cols-1 md:grid-cols-[280px_1fr_280px] min-h-0">
        {/* Left: Price Changes */}
        <div className={`border-r border-neutral-200 bg-white flex flex-col overflow-hidden ${mobileTab === "left" ? "" : "hidden md:flex"}`}>
          <div className="px-4 py-3 border-b border-neutral-200 flex items-center justify-between text-sm font-semibold">
            <span className="flex items-center gap-2"><TrendingDown className="h-4 w-4" /> Изменения цен</span>
            <span className="text-xs font-medium text-neutral-400 bg-neutral-100 px-2 py-0.5 rounded-full">{priceChanges.length}</span>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {priceChanges.length === 0 ? (
              <div className="text-center text-neutral-400 text-sm py-12">Изменения цен появятся<br/>после обновления товаров</div>
            ) : priceChanges.map((pc, i) => {
              const oldNum = parseFloat((pc.oldPrice || "").replace(/[^\d.,]/g, "").replace(",", "."));
              const newNum = parseFloat((pc.newPrice || "").replace(/[^\d.,]/g, "").replace(",", "."));
              const disc = !isNaN(oldNum) && !isNaN(newNum) ? Math.round(oldNum - newNum) : 0;
              return (
                <div key={i} className="p-3 rounded-lg border border-neutral-200 border-l-2 border-l-emerald-500">
                  <a href={pc.link} target="_blank" rel="noopener" className="text-xs font-semibold leading-tight hover:text-blue-600:text-blue-400 line-clamp-2">{pc.name}</a>
                  <div className="flex items-center gap-2 mt-1.5">
                    <span className="text-xs text-neutral-400 line-through">{pc.oldPrice}</span>
                    <span className="text-sm font-bold text-emerald-600">{pc.newPrice}</span>
                    {disc > 0 && <span className="text-[10px] font-semibold text-emerald-600 bg-emerald-50/30 px-1.5 py-0.5 rounded">−{disc.toLocaleString("ru-RU")} ₽</span>}
                  </div>
                  <div className="text-[10px] text-neutral-400 mt-1">{mpLabel(pc.marketplace)} {pc.detectedAt ? new Date(pc.detectedAt).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""}</div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Center: Products */}
        <div className={`bg-neutral-50 flex flex-col overflow-hidden ${mobileTab === "center" ? "" : "hidden md:flex"}`}>
          <div className="px-4 py-3 border-b border-neutral-200 bg-white flex items-center justify-between text-sm font-semibold">
            <span>Товары</span>
            <span className="text-xs font-medium text-neutral-400 bg-neutral-100 px-2 py-0.5 rounded-full">{products.length}</span>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {products.length === 0 ? (
              <div className="text-center text-neutral-400 text-sm py-12">Вставьте ссылку на категорию<br/>и нажмите «Парсить»</div>
            ) : products.map((p, i) => {
              const priceNum = parseFloat((p.price || "").replace(/[^\d.,]/g, "").replace(",", "."));
              const priceStr = !isNaN(priceNum) ? priceNum.toLocaleString("ru-RU") + " ₽" : p.price || "—";
              return (
                <a key={i} href={p.link} target="_blank" rel="noopener" className="block p-3 rounded-lg border border-neutral-200 bg-white hover:border-neutral-950:border-white transition-all">
                  <div className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold text-white uppercase mb-1.5 ${mpColor(p.marketplace)}`}>{mpLabel(p.marketplace)}</div>
                  <div className="text-xs font-semibold leading-tight line-clamp-2 mb-1">{p.name}</div>
                  <div className="text-base font-bold">{priceStr}</div>
                  {p.rating ? <div className="text-xs text-orange-500 mt-1">★ {p.rating.toFixed(1)}</div> : null}
                </a>
              );
            })}
          </div>
        </div>

        {/* Right: Logs */}
        <div className={`border-l border-neutral-200 bg-white flex flex-col overflow-hidden ${mobileTab === "right" ? "" : "hidden md:flex"}`}>
          <div className="px-4 py-3 border-b border-neutral-200 flex items-center justify-between text-sm font-semibold">
            <span>📋 Логи</span>
            <button onClick={() => setLogs([])} className="text-[10px] font-medium text-neutral-400 border border-neutral-200 rounded px-2 py-0.5 hover:text-neutral-950:text-white transition-colors">Очистить</button>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1 font-mono text-[11px]">
            {logs.length === 0 ? (
              <div className="text-center text-neutral-400 text-xs py-12">Логи появятся после запуска</div>
            ) : [...logs].reverse().map((l, i) => (
              <div key={i} className={`px-2.5 py-1.5 rounded text-xs ${l.type === "success" ? "bg-emerald-50/20 text-emerald-700 border-l-2 border-emerald-500" : l.type === "error" ? "bg-red-50/20 text-red-600 border-l-2 border-red-500" : "bg-neutral-50"}`}>
                <span className="text-neutral-400 mr-1.5">{l.timestamp ? new Date(l.timestamp).toLocaleTimeString("ru-RU") : ""}</span>
                {l.message}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Toasts */}
      <div className="fixed top-4 right-4 z-[9999] flex flex-col gap-2">
        {toasts.map((t) => (
          <div key={t.id} className={`px-4 py-2.5 rounded-lg text-sm font-medium border border-neutral-200 bg-white shadow-lg animate-[slide-in_0.3s_ease] ${t.type === "success" ? "border-l-3 border-l-emerald-500" : t.type === "error" ? "border-l-3 border-l-red-500" : "border-l-3 border-l-neutral-950"}`}>
            {t.msg}
          </div>
        ))}
      </div>

      {/* Add Product Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={() => setShowAddModal(false)}>
          <div className="bg-white border border-neutral-200 rounded-2xl p-8 w-full max-w-md shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-start mb-4">
              <h2 className="text-xl font-bold">Добавить товар</h2>
              <button onClick={() => setShowAddModal(false)} className="text-neutral-400 hover:text-neutral-950:text-white"><X className="h-5 w-5" /></button>
            </div>
            <p className="text-sm text-neutral-500 mb-6">Вставьте ссылку на товар с маркетплейса</p>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-500 uppercase tracking-wider mb-1.5">URL товара</label>
                <input type="text" value={addUrl} onChange={(e) => setAddUrl(e.target.value)} placeholder="https://www.wildberries.ru/catalog/..." className="w-full px-3 py-2.5 rounded-lg border border-neutral-200 bg-neutral-50 text-sm outline-none focus:border-neutral-950:border-white transition-colors" spellCheck={false} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-neutral-500 uppercase tracking-wider mb-1.5">Категория (необязательно)</label>
                <input type="text" value={addCategory} onChange={(e) => setAddCategory(e.target.value)} placeholder="Авто, Телефоны, Одежда..." className="w-full px-3 py-2.5 rounded-lg border border-neutral-200 bg-neutral-50 text-sm outline-none focus:border-neutral-950:border-white transition-colors" />
              </div>
            </div>
            <button onClick={submitAddProduct} className="w-full mt-6 py-2.5 rounded-lg bg-neutral-950 text-white text-sm font-medium hover:opacity-90 transition-opacity">Добавить</button>
          </div>
        </div>
      )}

      {/* DB Modal */}
      {showDbModal && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={() => setShowDbModal(false)}>
          <div className="bg-white border border-neutral-200 rounded-2xl p-8 w-full max-w-5xl max-h-[85vh] shadow-2xl flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-start mb-4">
              <h2 className="text-xl font-bold">DB Manager</h2>
              <button onClick={() => setShowDbModal(false)} className="text-neutral-400 hover:text-neutral-950:text-white"><X className="h-5 w-5" /></button>
            </div>
            <div className="flex-1 overflow-auto mb-4 border border-neutral-200 rounded-lg">
              <table className="w-full text-xs">
                <thead><tr className="bg-neutral-50"><th className="p-2 text-left font-semibold border-b border-neutral-200">ID</th><th className="p-2 text-left font-semibold border-b border-neutral-200">Название</th><th className="p-2 text-left font-semibold border-b border-neutral-200">Цена</th><th className="p-2 text-left font-semibold border-b border-neutral-200">МП</th><th className="p-2 text-left font-semibold border-b border-neutral-200">Категория</th><th className="p-2 text-left font-semibold border-b border-neutral-200">Обновлён</th><th className="p-2 text-left font-semibold border-b border-neutral-200">Действия</th></tr></thead>
                <tbody>{dbRows.map((r: any) => (
                  <tr key={r.id} className="border-b border-neutral-100">
                    <td className="p-2">{r.id}</td>
                    <td className="p-2 max-w-[200px] truncate" title={r.name}>{r.name}</td>
                    <td className="p-2">{r.price}</td>
                    <td className="p-2">{mpLabel(r.marketplace)}</td>
                    <td className="p-2">{r.category || ""}</td>
                    <td className="p-2">{r.updatedAt ? new Date(r.updatedAt).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""}</td>
                    <td className="p-2"><button onClick={() => deleteDbRow(r.id)} className="text-red-500 hover:text-red-700 text-[11px] font-medium">Удалить</button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <button onClick={loadDbRows} className="w-full py-2.5 rounded-lg bg-neutral-950 text-white text-sm font-medium hover:opacity-90 transition-opacity">Обновить</button>
          </div>
        </div>
      )}
    </div>
  );
}
