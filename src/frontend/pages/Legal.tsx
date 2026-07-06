"use client";

import React from "react";
import { Navigation, Footer } from "../components/Layout";

export default function Legal() {
  return (
    <div className="min-h-screen bg-white text-neutral-950">
      <Navigation />
      <div className="pt-32 pb-24 px-6">
        <div className="max-w-3xl mx-auto">
          <h1 className="text-4xl font-bold tracking-tight mb-8">Правовая информация</h1>

          <div className="space-y-8 text-neutral-600 leading-relaxed">
            <section>
              <h2 className="text-xl font-semibold text-neutral-950 mb-3">1. Предмет сервиса</h2>
              <p>DEVSKIDKA — сервис для мониторинга цен на товары маркетплейсов (Wildberries, Ozon, Avito) для личного использования. Сервис собирает, хранит и отображает только общедоступные данные о ценах, доступные любому пользователю интернета без регистрации.</p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-neutral-950 mb-3">2. Используемые данные</h2>
              <p>Сервис собирает исключительно:</p>
              <ul className="list-disc pl-5 mt-2 space-y-1">
                <li>Названия товаров</li>
                <li>Текущие и прежние цены</li>
                <li>Ссылки на товары</li>
                <li>Рейтинги товаров</li>
                <li>Названия маркетплейсов</li>
              </ul>
              <p className="mt-2">Сервис <strong>не собирает</strong> и <strong>не хранит</strong>:</p>
              <ul className="list-disc pl-5 mt-2 space-y-1">
                <li>Описания товаров (тексты, характеристики)</li>
                <li>Фотографии и изображения</li>
                <li>Персональные данные пользователей маркетплейсов</li>
                <li>Данные о продавцах</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-neutral-950 mb-3">3. Правовое основание</h2>
              <p>Сбор общедоступных данных о ценах осуществляется на основании:</p>
              <ul className="list-disc pl-5 mt-2 space-y-1">
                <li>Статьи 7 Федерального закона от 27.07.2006 № 149-ФЗ «Об информации, информационных технологиях и о защите информации» — право на свободный доступ к информации</li>
                <li>Статьи 1259 ГК РФ — цены и технические характеристики товаров не являются объектами авторского права</li>
                <li>Судебной практики 2026 года — автоматизированный сбор общедоступных данных признан законным способом получения информации</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-neutral-950 mb-3">4. Используемые методы</h2>
              <p>Для сбора данных используются:</p>
              <ul className="list-disc pl-5 mt-2 space-y-1">
                <li>Официальный API Wildberries (search.wb.ru)</li>
                <li>Автоматизированный сбор с соблюдением пауз между запросами</li>
                <li>Соблюдение ограничений нагрузки на серверы маркетплейсов</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-neutral-950 mb-3">5. Ограничения использования</h2>
              <p>Собранные данные предназначены исключительно для:</p>
              <ul className="list-disc pl-5 mt-2 space-y-1">
                <li>Личного мониторинга цен</li>
                <li>Принятия решений о покупке</li>
                <li>Анализа динамики цен</li>
              </ul>
              <p className="mt-2">Запрещается использование сервиса для перепродажи данных, создания конкурирующих баз данных или иных коммерческих целей без письменного согласия правообладателей.</p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-neutral-950 mb-3">6. Контакты</h2>
              <p>По вопросам правовой информации: devskidka@proton.me</p>
            </section>
          </div>
        </div>
      </div>
      <Footer />
    </div>
  );
}
