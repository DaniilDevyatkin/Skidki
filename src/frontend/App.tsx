"use client";

import React from "react";
import Landing from "./pages/Landing";
import LoginPage from "./pages/Login";
import RegisterPage from "./pages/Register";
import TariffsPage from "./pages/Tariffs";
import AppDashboard from "./pages/AppDashboard";
import LegalPage from "./pages/Legal";

function getPage() {
  const path = location.pathname;
  if (path === "/login.html" || path === "/login") return "login";
  if (path === "/register.html" || path === "/register") return "register";
  if (path === "/tariffs.html" || path === "/tariffs") return "tariffs";
  if (path === "/app.html" || path === "/app") return "app";
  if (path === "/legal.html" || path === "/legal") return "legal";
  return "landing";
}

export default function App() {
  const page = getPage();
  if (page === "login") return <LoginPage />;
  if (page === "register") return <RegisterPage />;
  if (page === "tariffs") return <TariffsPage />;
  if (page === "app") return <AppDashboard />;
  if (page === "legal") return <LegalPage />;
  return <Landing />;
}
