import React, { createContext, useContext, useState, useEffect } from "react";
import axios from "axios";
import { forgetPanelData } from "../hooks/usePanelData";
import { dropToken, keepToken, savedToken } from "../lib/session";
import { sessionEnded } from "../lib/signingIn";

export const AuthContext = createContext<any>(null);

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<any>(null);
  const [token, setToken] = useState<string | null>(
    savedToken
  );
  const [loading, setLoading] = useState(true);
  /** The panel does not say who this is: it is restarting, or the line is down. */
  const [silent, setSilent] = useState(false);

  useEffect(() => {
    if (!token) return setLoading(false);
    axios.defaults.headers.common["Authorization"] = `Bearer ${token}`;
    let waiting = true;
    let again = 0;
    const ask = () => axios.get("/api/auth/me").then((res) => {
      setUser(res.data.user);
      setSilent(false);
      setLoading(false);
    }).catch((error) => {
      if (!waiting) return;
      if (sessionEnded(error)) return logout();
      setSilent(true);
      again = window.setTimeout(ask, 3000);
    });
    void ask();
    return () => { waiting = false; clearTimeout(again); };
  }, [token]);

  useEffect(() => {
    // A mistyped old password is refused with a 401 too, so after any other one the panel is asked whether it still knows this person.
    const interceptor = axios.interceptors.response.use(undefined, (error) => {
      if (sessionEnded(error)) logout();
      else if (error.response?.status === 401 && axios.defaults.headers.common["Authorization"]) void refreshUser();
      return Promise.reject(error);
    });
    return () => axios.interceptors.response.eject(interceptor);
  }, []);

  const login = (token: string, user: any) => {
    forgetPanelData();
    setToken(token);
    setUser(user);
    keepToken(token);
  };

  const logout = () => {
    forgetPanelData();
    setToken(null);
    setUser(null);
    dropToken();
    delete axios.defaults.headers.common["Authorization"];
  };

  const refreshUser = async () => {
    try {
      const res = await axios.get("/api/auth/me");
      setUser(res.data.user);
    } catch (e) {
      // ignore
    }
  };

  const updateUser = (updatedFields: any) => {
    setUser((prev: any) => (prev ? { ...prev, ...updatedFields } : prev));
  };

  return (
    <AuthContext.Provider value={{ user, token, login, logout, loading, silent, refreshUser, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
