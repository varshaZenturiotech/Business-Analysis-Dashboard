import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../../store/index.js";

export default function ProtectedRoute({ children }) {
  const user = useAuth((s) => s.user);
  const loc = useLocation();
  return user ? children : <Navigate to="/login" replace state={{ from: loc }} />;
}
