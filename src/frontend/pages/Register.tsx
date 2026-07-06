"use client";

import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";

function FloatingProducts() {
  const items = [
    { label: "Скидка", name: "−22 176 ₽", desc: "Samsung S25 Ultra", x: -140, y: -90, rotate: 10, delay: 0 },
    { label: "Скидка", name: "−37 500 ₽", desc: "MacBook Air M3", x: 140, y: -30, rotate: -8, delay: 1.5 },
    { label: "Скидка", name: "−19 204 ₽", desc: "iPhone 17 Pro Max", x: -20, y: 90, rotate: 6, delay: 3 },
  ];

  return (
    <div className="absolute inset-0 flex items-center justify-center pointer-events-none" style={{ perspective: "1000px" }}>
      {items.map((item, i) => (
        <motion.div
          key={i}
          className="absolute w-[170px] p-4 rounded-xl border border-neutral-200 bg-white/80 backdrop-blur-sm shadow-lg"
          initial={{ opacity: 0, y: 30, rotateX: 15 }}
          animate={{
            opacity: 0.7,
            y: [item.y, item.y - 8, item.y],
            x: item.x,
            rotate: item.rotate,
            rotateX: 15,
          }}
          transition={{
            opacity: { duration: 0.6, delay: 0.2 + i * 0.1 },
            y: { duration: 4 + i, repeat: Infinity, ease: "easeInOut", delay: item.delay },
          }}
          style={{ transformStyle: "preserve-3d" }}
        >
          <div className="text-[9px] font-bold uppercase tracking-wider text-neutral-400 mb-1">{item.label}</div>
          <div className="text-lg font-bold text-neutral-950 mb-0.5">{item.name}</div>
          <div className="text-xs text-neutral-500">{item.desc}</div>
        </motion.div>
      ))}
    </div>
  );
}

export default function Register() {
  const [login, setLogin] = useState("");
  const [pass, setPass] = useState("");
  const [captchaId, setCaptchaId] = useState("");
  const [captchaA, setCaptchaA] = useState(0);
  const [captchaB, setCaptchaB] = useState(0);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    loadCaptcha();
  }, []);

  async function loadCaptcha() {
    try {
      const r = await fetch("/api/captcha");
      const d = await r.json();
      setCaptchaId(d.id);
      setCaptchaA(d.a);
      setCaptchaB(d.b);
      setAnswer("");
    } catch {}
  }

  async function doRegister() {
    if (!login || login.length < 3) { setError("Логин минимум 3 символа"); return; }
    if (!pass || pass.length < 6) { setError("Пароль минимум 6 символов"); return; }
    const num = parseInt(answer);
    if (num !== captchaA + captchaB) { setError("Неверный ответ на captcha"); loadCaptcha(); return; }
    try {
      const r = await fetch("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ login, password: pass, captcha: num, captchaId }) });
      const d = await r.json();
      if (d.error) { setError(d.error); loadCaptcha(); return; }
      localStorage.setItem("token", d.token);
      localStorage.setItem("user", d.user);
      location.href = "/app.html";
    } catch (e: any) { setError("Ошибка регистрации"); }
  }

  return (
    <div className="min-h-screen bg-white text-neutral-950 flex">
      <div className="hidden lg:flex lg:w-1/2 relative items-center justify-center bg-neutral-50 overflow-hidden">
        <FloatingProducts />
      </div>

      <div className="w-full lg:w-1/2 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md">
          <a href="/" className="text-2xl font-bold tracking-tight text-neutral-950 block mb-12">DEVSKIDKA</a>
          <h1 className="text-3xl font-bold tracking-tight mb-2">Регистрация</h1>
          <p className="text-neutral-500 mb-8">Создайте аккаунт за 30 секунд</p>
          {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-600 text-sm mb-6">{error}</div>}
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-neutral-600 mb-1.5">Логин</label>
              <input type="text" value={login} onChange={(e) => setLogin(e.target.value)} placeholder="Придумайте логин" className="w-full px-4 py-3 rounded-xl border border-neutral-200 bg-neutral-50 text-neutral-950 placeholder-neutral-400 outline-none focus:border-neutral-950 transition-colors text-sm" autoFocus />
            </div>
            <div>
              <label className="block text-sm font-medium text-neutral-600 mb-1.5">Пароль</label>
              <input type="password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="Минимум 6 символов" className="w-full px-4 py-3 rounded-xl border border-neutral-200 bg-neutral-50 text-neutral-950 placeholder-neutral-400 outline-none focus:border-neutral-950 transition-colors text-sm" />
            </div>
            <div className="flex items-center gap-4 p-4 rounded-xl border border-neutral-200 bg-neutral-50">
              <span className="text-lg font-semibold text-neutral-950">{captchaA} + {captchaB}</span>
              <span className="text-neutral-400">=</span>
              <input type="number" value={answer} onChange={(e) => setAnswer(e.target.value)} onKeyDown={(e) => e.key === "Enter" && doRegister()} placeholder="?" className="flex-1 px-3 py-2 rounded-lg border border-neutral-200 bg-white text-center text-lg font-semibold outline-none focus:border-neutral-950 transition-colors" />
            </div>
          </div>
          <button onClick={doRegister} className="w-full mt-6 px-5 py-3 rounded-xl bg-neutral-950 text-white font-medium hover:bg-neutral-800 transition-colors text-sm">Зарегистрироваться</button>
          <p className="text-center text-sm text-neutral-500 mt-6">
            Уже есть аккаунт? <a href="/login.html" className="text-neutral-950 font-medium hover:underline">Войти</a>
          </p>
        </div>
      </div>
    </div>
  );
}
