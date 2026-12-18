import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../store/index.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AuthForm({ mode }) {
  const signup = mode === "signup";
  const { login, signup: doSignup } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    const v = {};
    if (signup && f.name.trim().length < 2) v.name = "Enter your full name.";
    if (!EMAIL.test(f.email)) v.email = "Enter a valid email address.";
    if (f.password.length < 8) v.password = "Use at least 8 characters.";
    setErrs(v);
    if (Object.keys(v).length) return;
    setBusy(true);
    try { await (signup ? doSignup(f) : login(f)); nav("/", { replace: true }); }
    catch (err) { setErrs({ form: err.message }); }
    finally { setBusy(false); }
  };

  const field = (k, label, type, auto) => (
    <div>
      <label htmlFor={k} className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">{label}</label>
      <input id={k} type={type} autoComplete={auto} value={f[k]} onChange={set(k)} className="input" aria-invalid={!!errs[k]} aria-describedby={errs[k] ? `${k}-e` : undefined} />
      {errs[k] && <p id={`${k}-e`} className="mt-1 text-xs text-rose-500">{errs[k]}</p>}
    </div>
  );

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-900 p-6">
      <form onSubmit={submit} noValidate className="card w-full max-w-sm space-y-4 p-8">
        <div>
          <h1 className="text-xl">{signup ? "Create your account" : "Sign in to Business Analysis"}</h1>
          <p className="mt-1 text-sm text-slate-500">{signup ? "Use your work email." : "Enter your credentials to open the dashboard."}</p>
        </div>
        {errs.form && <p role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-500">{errs.form}</p>}
        {signup && field("name", "Full name", "text", "name")}
        {field("email", "Email", "email", "email")}
        {field("password", "Password", "password", signup ? "new-password" : "current-password")}
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Please wait..." : signup ? "Create account" : "Sign in"}</button>
        <p className="text-center text-sm text-slate-500">
          {signup ? "Already registered? " : "New here? "}
          <Link className="font-medium text-indigo-500 hover:underline" to={signup ? "/login" : "/signup"}>{signup ? "Sign in" : "Create an account"}</Link>
        </p>
      </form>
    </div>
  );
}
