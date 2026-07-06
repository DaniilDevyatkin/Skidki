"use client";

import React, { useState } from "react";
import { motion } from "framer-motion";

function FloatingProducts() {
  const items = [
    { label: "Wildberries", name: "Nike Air Max", price: "8 990 ₽", x: -160, y: -80, rotate: -12, delay: 0 },
    { label: "Ozon", name: "Sony WH-1000XM5", price: "24 990 ₽", x: 160, y: -40, rotate: 8, delay: 1.5 },
    { label: "Avito", name: "iPad Air M2", price: "45 000 ₽", x: 0, y: 80, rotate: -5, delay: 3 },
  ];

  return (
    <div className="absolute inset-0 flex items-center justify-center pointer-events-none" style={{ perspective: "1000px" }}>
      {items.map((item, i) => (
        <motion.div
          key={i}
          className="absolute w-[180px] p-4 rounded-xl border border-neutral-200 bg-white/80 backdrop-blur-sm shadow-lg"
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
          <div className="text-xs font-semibold text-neutral-800 mb-1">{item.name}</div>
          <div className="text-sm font-bold text-neutral-950">{item.price}</div>
        </motion.div>
      ))}
    </div>
  );
}

export default function Login() {
  const [login, setLogin] = useState("");
  const [pass, setPass] = useState("");
  const [error, setError] = useState("");

  async function doLogin() {
    if (!login || !pass) { setError("Заполните все поля"); return; }
    try {
      const r = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ login, password: pass }) });
      const d = await r.json();
      if (d.error) { setError(d.error); return; }
      localStorage.setItem("token", d.token);
      localStorage.setItem("user", d.user);
      location.href = "/app.html";
    } catch (e: any) { setError("Ошибка: " + e.message); }
  }

  return (
    <div className="min-h-screen bg-white text-neutral-950 flex">
      {/* Left: 3D visual */}
      <div className="hidden lg:flex lg:w-1/2 relative items-center justify-center bg-neutral-50 overflow-hidden">
        <FloatingProducts />
      </div>

      {/* Right: Form */}
      <div className="w-full lg:w-1/2 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md">
          <a href="/" className="text-2xl font-bold tracking-tight text-neutral-950 block mb-12">DEVSKIDKA</a>
          <h1 className="text-3xl font-bold tracking-tight mb-2">Вход</h1>
          <p className="text-neutral-500 mb-8">Войдите в свой аккаунт</p>
          {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-600 text-sm mb-6">{error}</div>}
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-neutral-600 mb-1.5">Логин</label>
              <input type="text" value={login} onChange={(e) => setLogin(e.target.value)} onKeyDown={(e) => e.key === "Enter" && doLogin()} placeholder="Ваш логин" className="w-full px-4 py-3 rounded-xl border border-neutral-200 bg-neutral-50 text-neutral-950 placeholder-neutral-400 outline-none focus:border-neutral-950 transition-colors text-sm" autoFocus />
            </div>
            <div>
              <label className="block text-sm font-medium text-neutral-600 mb-1.5">Пароль</label>
              <input type="password" value={pass} onChange={(e) => setPass(e.target.value)} onKeyDown={(e) => e.key === "Enter" && doLogin()} placeholder="Ваш пароль" className="w-full px-4 py-3 rounded-xl border border-neutral-200 bg-neutral-50 text-neutral-950 placeholder-neutral-400 outline-none focus:border-neutral-950 transition-colors text-sm" />
            </div>
          </div>
          <button onClick={doLogin} className="w-full mt-6 px-5 py-3 rounded-xl bg-neutral-950 text-white font-medium hover:bg-neutral-800 transition-colors text-sm">Войти</button>
          <p className="text-center text-sm text-neutral-500 mt-6">
            Нет аккаунта? <a href="/register.html" className="text-neutral-950 font-medium hover:underline">Зарегистрироваться</a>
          </p>
        </div>
      </div>
    </div>
  );
}
