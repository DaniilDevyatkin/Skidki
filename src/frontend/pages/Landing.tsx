"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion, type Variants } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { Navigation, Footer } from "../components/Layout";

const fadeUp: Variants = {
  hidden: { opacity: 0, y: 24 },
  show: { opacity: 1, y: 0, transition: { duration: 0.6, ease: "easeOut" } },
};

function FloatingCards() {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none">
      {/* Card 1 - left */}
      <motion.div
        className="absolute w-[260px] p-5 rounded-2xl border border-neutral-200 bg-white shadow-[0_25px_60px_rgba(0,0,0,0.1)]"
        style={{ left: "8%", top: "25%" }}
        initial={{ opacity: 0, y: 60, rotateY: -15, rotateX: 10 }}
        animate={{ opacity: 1, y: [0, -12, 0], rotateY: -15, rotateX: 10 }}
        transition={{
          opacity: { duration: 0.8, delay: 0.3 },
          y: { duration: 5, repeat: Infinity, ease: "easeInOut" },
        }}
      >
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#cb11ab] mb-2">Wildberries</div>
        <div className="text-sm font-semibold text-neutral-900 mb-3 leading-tight">Samsung Galaxy S25 Ultra 12/512</div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-neutral-400 line-through">89 990 ₽</span>
          <span className="text-lg font-bold text-neutral-900">67 814 ₽</span>
          <span className="text-[10px] font-semibold bg-neutral-900 text-white px-2 py-0.5 rounded-full">−22 176 ₽</span>
        </div>
      </motion.div>

      {/* Card 2 - center-right */}
      <motion.div
        className="absolute w-[260px] p-5 rounded-2xl border border-neutral-200 bg-white shadow-[0_25px_60px_rgba(0,0,0,0.1)]"
        style={{ right: "10%", top: "15%" }}
        initial={{ opacity: 0, y: 60, rotateY: 10, rotateX: 8 }}
        animate={{ opacity: 1, y: [0, -15, 0], rotateY: 10, rotateX: 8 }}
        transition={{
          opacity: { duration: 0.8, delay: 0.5 },
          y: { duration: 6, repeat: Infinity, ease: "easeInOut", delay: 1.5 },
        }}
      >
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#005bff] mb-2">Ozon</div>
        <div className="text-sm font-semibold text-neutral-900 mb-3 leading-tight">iPhone 17 Pro Max 256GB</div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-neutral-400 line-through">109 990 ₽</span>
          <span className="text-lg font-bold text-neutral-900">90 786 ₽</span>
          <span className="text-[10px] font-semibold bg-neutral-900 text-white px-2 py-0.5 rounded-full">−19 204 ₽</span>
        </div>
      </motion.div>

      {/* Card 3 - bottom-left */}
      <motion.div
        className="absolute w-[260px] p-5 rounded-2xl border border-neutral-200 bg-white shadow-[0_25px_60px_rgba(0,0,0,0.1)]"
        style={{ left: "15%", bottom: "18%" }}
        initial={{ opacity: 0, y: 60, rotateY: -8, rotateX: 12 }}
        animate={{ opacity: 1, y: [0, -10, 0], rotateY: -8, rotateX: 12 }}
        transition={{
          opacity: { duration: 0.8, delay: 0.7 },
          y: { duration: 5.5, repeat: Infinity, ease: "easeInOut", delay: 3 },
        }}
      >
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#00aa75] mb-2">Avito</div>
        <div className="text-sm font-semibold text-neutral-900 mb-3 leading-tight">MacBook Air M3 15" 16/512</div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-neutral-400 line-through">149 900 ₽</span>
          <span className="text-lg font-bold text-neutral-900">112 400 ₽</span>
          <span className="text-[10px] font-semibold bg-neutral-900 text-white px-2 py-0.5 rounded-full">−37 500 ₽</span>
        </div>
      </motion.div>
    </div>
  );
}

const Hero = () => {
  return (
    <section className="relative min-h-screen flex items-center justify-center overflow-hidden bg-white">
      <FloatingCards />
      <div className="relative z-10 w-full text-center px-6">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.2 }} className="space-y-8">
          <h1 className="text-5xl sm:text-6xl md:text-7xl lg:text-8xl font-bold tracking-tighter leading-[1.05] text-neutral-950">
            <span className="block">Не пропускай</span>
            <span className="block">скидки на маркетплейсах</span>
          </h1>
          <p className="max-w-2xl mx-auto text-lg md:text-xl leading-relaxed text-neutral-500">
            Отслеживайте цены на Wildberries, Ozon и Avito. Мгновенные уведомления о снижении цен, автоматическая актуализация, аналитика скидок.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-4">
            <a href="/register.html" className="group inline-flex items-center gap-3 px-8 py-4 rounded-full bg-neutral-950 text-white font-medium hover:bg-neutral-800 transition-colors">
              Начать бесплатно
              <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
            </a>
            <a href="/tariffs.html" className="px-8 py-4 rounded-full border border-neutral-200 bg-white font-medium hover:bg-neutral-50 transition-colors">
              Тарифы
            </a>
          </div>
        </motion.div>
      </div>
    </section>
  );
};

const HowItWorks = () => {
  const steps = [
    { num: "1", title: "Добавьте товары", desc: "Вставьте ссылки на товары с Wildberries, Ozon или Avito. Мы автоматически определим маркетплейс." },
    { num: "2", title: "Мы следим за ценами", desc: "20 параллельных процессов проверяют цены каждые 5 минут. Вы всегда видите актуальную информацию." },
    { num: "3", title: "Экономьте", desc: "Получайте мгновенные уведомления о снижении цен. Самые большие скидки — вверху списка." },
  ];

  return (
    <section id="how" className="relative py-24 lg:py-32 bg-neutral-50">
      <div className="w-full">
        <motion.div variants={fadeUp} initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.3 }} className="text-center mb-16 px-6">
          <h2 className="text-4xl md:text-5xl font-bold tracking-tight text-neutral-950 mb-6">Три шага к экономии</h2>
          <p className="text-lg text-neutral-500 max-w-2xl mx-auto">Простой процесс: добавьте товары — мы следим за ценами — вы экономите</p>
        </motion.div>
        <motion.div initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.2 }} transition={{ staggerChildren: 0.1 }} className="grid grid-cols-1 md:grid-cols-3 gap-6 px-6 lg:px-12">
          {steps.map((step) => (
            <motion.div key={step.num} variants={fadeUp} className="group relative p-8 rounded-2xl border border-neutral-200 bg-white hover:border-neutral-300 transition-all text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-950 text-white font-bold text-lg mb-6 mx-auto">{step.num}</div>
              <h3 className="text-xl font-semibold tracking-tight text-neutral-950 mb-3">{step.title}</h3>
              <p className="text-neutral-500 leading-relaxed">{step.desc}</p>
            </motion.div>
          ))}
        </motion.div>
      </div>
    </section>
  );
};

const CTA = () => (
  <section className="relative py-24 lg:py-32 bg-white">
    <div className="w-full text-center px-6">
      <motion.div variants={fadeUp} initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.3 }}>
        <h2 className="text-4xl md:text-5xl font-bold tracking-tight text-neutral-950 mb-6">Начните экономить сегодня</h2>
        <p className="text-lg text-neutral-500 mb-10">Бесплатный тариф без ограничений по времени. Регистрация за 30 секунд.</p>
        <a href="/register.html" className="inline-flex items-center gap-3 px-8 py-4 rounded-full bg-neutral-950 text-white font-medium hover:bg-neutral-800 transition-colors">
          Создать аккаунт
          <ArrowRight className="h-4 w-4" />
        </a>
      </motion.div>
    </div>
  </section>
);

export default function Landing() {
  return (
    <div className="min-h-screen bg-white text-neutral-950">
      <Navigation />
      <Hero />
      <HowItWorks />
      <CTA />
      <Footer />
    </div>
  );
}
