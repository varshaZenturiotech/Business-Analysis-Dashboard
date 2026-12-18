import { Navigate, Route, Routes } from "react-router-dom";
import { useEffect } from "react";
import AuthForm from "./components/auth/AuthForm.jsx";
import ProtectedRoute from "./components/auth/ProtectedRoute.jsx";
import Shell from "./components/layout/Shell.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Insights from "./pages/Insights.jsx";
import Compare from "./pages/Compare.jsx";
import Report from "./pages/Report.jsx";
import Import from "./pages/Import.jsx";
import CollectionView from "./pages/CollectionView.jsx";
import { useApp, useAuth } from "./store/index.js";

export default function App() {
  const theme = useApp((s) => s.theme);
  const { user, ready, init } = useAuth();
  useEffect(() => { init(); }, [init]);
  useEffect(() => { document.documentElement.classList.toggle("dark", theme === "dark"); }, [theme]);
  if (!ready) return <div className="flex min-h-screen items-center justify-center bg-slate-900 text-sm text-slate-400">Checking your session...</div>;
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <AuthForm mode="login" />} />
      <Route path="/signup" element={user ? <Navigate to="/" replace /> : <AuthForm mode="signup" />} />
      <Route element={<ProtectedRoute><Shell /></ProtectedRoute>}>
        <Route path="/" element={<Insights />} />
        <Route path="/data" element={<Dashboard />} />
        <Route path="/compare" element={<Compare />} />
        <Route path="/report" element={<Report />} />
        <Route path="/import" element={<Import />} />
        <Route path="/collections/:name" element={<CollectionView />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
