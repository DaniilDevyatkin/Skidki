"use client";

import React, { useState, useEffect } from "react";
import { Menu, X, User, LogOut } from "lucide-react";

interface UserProfile {
  login: string;
  plan: string;
  planUntil: string;
}

export function Navigation() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (token) {
      fetch("/api/auth/me", { headers: { Authorization: "Bearer " + token } })
        .then((r) => r.json())
        .then((d) => { if (d.login) setUser(d); })
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : "";
  }, [menuOpen]);

  const logout = async () => {
    const token = localStorage.getItem("token");
    if (token) {
      try { await fetch("/api/auth/logout", { method: "POST", headers: { Authorization: "Bearer " + token } }); } catch {}
    }
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    setUser(null);
    location.href = "/";
  };

  return (
    <nav className="fixed top-0 left-0 right-0 z-50 border-b border-neutral-200 bg-white">
      <div className="px-6 lg:px-12">
        <div className="flex items-center justify-between h-16">
          <a href="/" className="text-xl font-bold tracking-tight text-neutral-950">DEVSKIDKA</a>
          <div className="hidden md:flex items-center gap-8">
            <a href="/#how" className="text-sm font-medium text-neutral-500 hover:text-neutral-950 transition-colors">Как работает</a>
            <a href="/tariffs.html" className="text-sm font-medium text-neutral-500 hover:text-neutral-950 transition-colors">Тарифы</a>
            {user ? (
              <div className="flex items-center gap-4">
                <a href="/app.html" className="flex items-center gap-2 px-4 py-2 rounded-full border border-neutral-200 text-sm font-medium hover:border-neutral-950 transition-colors">
                  <User className="h-4 w-4" />
                  {user.login}
                  {user.plan === "full" && user.planUntil && (
                    <span className="text-[10px] font-semibold bg-neutral-950 text-white px-1.5 py-0.5 rounded-full ml-1">Full</span>
                  )}
                </a>
                <button onClick={logout} className="p-2 text-neutral-400 hover:text-neutral-950 transition-colors" title="Выйти">
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <>
                <a href="/login.html" className="text-sm font-medium text-neutral-500 hover:text-neutral-950 transition-colors">Войти</a>
                <a href="/register.html" className="px-5 py-2 text-sm font-medium rounded-full bg-neutral-950 text-white hover:bg-neutral-800 transition-colors">Регистрация</a>
              </>
            )}
          </div>
          <button onClick={() => setMenuOpen(!menuOpen)} className="md:hidden p-2 text-neutral-950">
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>
      {menuOpen && (
        <div className="md:hidden absolute top-16 left-0 right-0 bg-white border-b border-neutral-200">
          <div className="px-6 py-6 space-y-4">
            <a href="/#how" onClick={() => setMenuOpen(false)} className="block text-sm font-medium text-neutral-500 hover:text-neutral-950 transition-colors">Как работает</a>
            <a href="/tariffs.html" onClick={() => setMenuOpen(false)} className="block text-sm font-medium text-neutral-500 hover:text-neutral-950 transition-colors">Тарифы</a>
            {user ? (
              <>
                <a href="/app.html" onClick={() => setMenuOpen(false)} className="block text-sm font-medium text-neutral-500 hover:text-neutral-950 transition-colors">
                  {user.login}
                  {user.plan === "full" && <span className="ml-2 text-[10px] font-semibold bg-neutral-950 text-white px-1.5 py-0.5 rounded-full">Full</span>}
                </a>
                <button onClick={logout} className="block text-sm font-medium text-neutral-500 hover:text-neutral-950 transition-colors">Выйти</button>
              </>
            ) : (
              <>
                <a href="/login.html" className="block text-sm font-medium text-neutral-500 hover:text-neutral-950 transition-colors">Войти</a>
                <a href="/register.html" className="block w-full px-5 py-2 text-sm font-medium rounded-full bg-neutral-950 text-white text-center hover:bg-neutral-800 transition-colors">Регистрация</a>
              </>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}

export function Footer() {
  return (
    <footer className="border-t border-neutral-200 py-8 px-6">
      <div className="max-w-4xl mx-auto text-center">
        <p className="text-sm text-neutral-400 mb-3">DEVSKIDKA &copy; 2026</p>
        <p className="text-xs text-neutral-400 leading-relaxed">
          Сервис собирает только общедоступные данные о ценах на товары маркетплейсов для личного анализа.
          Не копирует описания, изображения и иные объекты авторского права.
          Подробнее: <a href="/legal.html" className="underline hover:text-neutral-600">Правовая информация</a>
        </p>
      </div>
    </footer>
  );
}
