"use client";

import React, { useState } from "react";
import { Navigation, Footer } from "../components/Layout";
import { motion } from "framer-motion";
import { Check } from "lucide-react";

const fadeUp = { hidden: { opacity: 0, y: 24 }, show: { opacity: 1, y: 0, transition: { duration: 0.6, ease: "easeOut" as const } } };

export default function Tariffs() {
  const [period, setPeriod] = useState<"month" | "year">("month");

  const freeFeatures = [
    "Отслеживание цен на Wildberries, Ozon и Avito",
    "Автоматическое обновление цен",
    "Уведомления о снижении цен",
    "История изменения цен",
    "Добавление товаров по ссылке",
    "Сортировка по размеру скидки",
    "Поиск по товарам",
  ];

  const fullFeatures = [
    "Отслеживание цен на Wildberries, Ozon и Avito",
    "Автоматическое обновление цен",
    "Уведомления о снижении цен",
    "История изменения цен",
    "Добавление товаров по ссылке",
    "Сортировка по размеру скидки",
    "Поиск по товарам",
    "Экспорт данных",
    "Приоритетная поддержка",
  ];

  async function buyFull() {
    const token = localStorage.getItem("token");
    if (!token) { alert("Войдите в аккаунт для оплаты"); location.href = "/login.html"; return; }
    try {
      const r = await fetch("/api/pay/create", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
        body: JSON.stringify({ plan: "full", period }),
      });
      const d = await r.json();
      if (d.error) { alert(d.error); return; }
      if (d.confirmationUrl) { location.href = d.confirmationUrl; }
      else { alert("Оплата: " + d.status); }
    } catch (e: any) { alert("Ошибка: " + e.message); }
  }

  return (
    <div className="min-h-screen bg-white text-neutral-950">
      <Navigation />
      <div className="pt-32 pb-24 px-6">
        <motion.div variants={fadeUp} initial="hidden" animate="show" className="text-center mb-16">
          <h1 className="text-4xl md:text-5xl font-bold tracking-tight mb-4">Тарифы</h1>
          <p className="text-lg text-neutral-500 mb-8">Выберите план, который подходит именно вам</p>
          <div className="inline-flex items-center gap-0 p-0.5 rounded-xl border border-neutral-200 bg-neutral-50">
            <button onClick={() => setPeriod("month")} className={`px-6 py-2.5 rounded-lg text-sm font-medium transition-all ${period === "month" ? "bg-neutral-950 text-white" : "text-neutral-500 hover:text-neutral-950"}`}>Месяц</button>
            <button onClick={() => setPeriod("year")} className={`px-6 py-2.5 rounded-lg text-sm font-medium transition-all ${period === "year" ? "bg-neutral-950 text-white" : "text-neutral-500 hover:text-neutral-950"}`}>Год <span className="text-neutral-400 text-xs ml-1">-17%</span></button>
          </div>
        </motion.div>

        <div className="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Free */}
          <motion.div variants={fadeUp} initial="hidden" animate="show" className="relative p-8 rounded-2xl border border-neutral-200 bg-white">
            <div className="text-sm font-semibold text-neutral-500 mb-1">Free</div>
            <div className="text-xs text-neutral-400 mb-6">5 дней бесплатного использования</div>
            <div className="flex items-baseline gap-1 mb-1">
              <span className="text-5xl font-bold">0 ₽</span>
            </div>
            <div className="text-sm text-neutral-500 mb-8">Все функции бесплатно на 5 дней</div>
            <ul className="space-y-3 mb-8">
              {freeFeatures.map((f) => (
                <li key={f} className="flex items-center gap-3 text-sm text-neutral-700">
                  <Check className="h-4 w-4 text-neutral-950 shrink-0" />
                  {f}
                </li>
              ))}
            </ul>
            <button onClick={() => location.href = "/register.html"} className="w-full py-3 rounded-xl border border-neutral-200 text-sm font-medium hover:border-neutral-950 transition-colors">Начать бесплатно</button>
          </motion.div>

          {/* Full */}
          <motion.div variants={fadeUp} initial="hidden" animate="show" className="relative p-8 rounded-2xl border-2 border-neutral-950 bg-white">
            <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-4 py-1 rounded-full bg-neutral-950 text-white text-xs font-semibold">Популярный</div>
            <div className="text-sm font-semibold text-neutral-500 mb-1">Full</div>
            <div className="text-xs text-neutral-400 mb-6">Полное использование всех функций</div>
            <div className="flex items-baseline gap-1 mb-1">
              <span className="text-5xl font-bold">{period === "month" ? "250" : "2 500"} ₽</span>
              <span className="text-sm text-neutral-500">/{period === "month" ? "мес" : "год"}</span>
            </div>
            <div className="text-sm text-neutral-500 mb-8">{period === "month" ? "Оплата ежемесячно" : "Оплата 2 500 ₽ раз в год (экономия 500 ₽)"}</div>
            <ul className="space-y-3 mb-8">
              {fullFeatures.map((f) => (
                <li key={f} className="flex items-center gap-3 text-sm text-neutral-700">
                  <Check className="h-4 w-4 text-neutral-950 shrink-0" />
                  {f}
                </li>
              ))}
            </ul>
            <button onClick={buyFull} className="w-full py-3 rounded-xl bg-neutral-950 text-white text-sm font-medium hover:bg-neutral-800 transition-colors">Подключить Full</button>
          </motion.div>
        </div>

        <p className="text-center text-sm text-neutral-400 mt-12">Оплата через ЮKassa. Безопасные платежи. Отмена в любой момент.</p>
      </div>
      <Footer />
    </div>
  );
}
