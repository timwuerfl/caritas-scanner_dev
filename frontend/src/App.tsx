import { lazy, Suspense, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { api, AuthError } from "./api";
import { Login } from "./components/Login";
import { Sidebar } from "./components/Sidebar";
import { Loading } from "./components/ui";
import { PeriodProvider } from "./period";
import type { Meta } from "./types";
import { Fragen } from "./views/Fragen";
import { Kalender } from "./views/Kalender";
import { Lage } from "./views/Lage";
import { Lagebericht } from "./views/Lagebericht";
import { Quellen } from "./views/Quellen";
import { QuestionEditor, QuestionManagement } from "./views/QuestionManagement";
import { Signale } from "./views/Signale";

// The network view carries d3-force; load it only when someone opens it.
const Netz = lazy(() => import("./views/Netz").then((m) => ({ default: m.Netz })));

export default function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);

  // Bumped after a successful sign-in to fetch meta again.
  const [session, setSession] = useState(0);

  useEffect(() => {
    let alive = true;
    api
      .meta()
      .then((m) => {
        if (!alive) return;
        setMeta(m);
        setAuthed(true);
      })
      .catch((e: unknown) => {
        if (alive) setAuthed(!(e instanceof AuthError));
      });
    return () => {
      alive = false;
    };
  }, [session]);

  return authed === null ? null : !authed ? (
    <Login onDone={() => setSession((n) => n + 1)} />
  ) : (
    <BrowserRouter>
      <PeriodProvider>
        <div className="shell">
          <Sidebar meta={meta} />
          <main className="page">
            <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Lage meta={meta} />} />
            <Route path="/fragen" element={<Fragen />} />
            <Route path="/fragen/verwalten" element={<QuestionManagement />} />
                <Route path="/fragen/neu" element={<QuestionEditor />} />
                <Route path="/fragen/:id/bearbeiten" element={<QuestionEditor />} />
                <Route path="/fragen/:id" element={<Fragen />} />
            <Route path="/netz" element={<Netz meta={meta} />} />
            <Route path="/lagebericht" element={<Lagebericht meta={meta} />} />
            <Route path="/lagebericht/:id" element={<Lagebericht meta={meta} />} />
            <Route path="/signale" element={<Signale meta={meta} />} />
            <Route path="/kalender" element={<Kalender meta={meta} />} />
            <Route path="/quellen" element={<Quellen meta={meta} />} />
            {/* template paths, so old links still land somewhere sensible */}
            <Route path="/digest/*" element={<Navigate to="/lagebericht" replace />} />
            <Route path="/signals" element={<Navigate to="/signale" replace />} />
            <Route path="/calendar" element={<Navigate to="/kalender" replace />} />
            <Route path="/coverage" element={<Navigate to="/quellen" replace />} />
            <Route path="/watchlist/*" element={<Navigate to="/netz" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
            </Suspense>
          </main>
        </div>
      </PeriodProvider>
    </BrowserRouter>
  );
}
