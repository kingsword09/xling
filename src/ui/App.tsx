import React, { lazy, Suspense, useEffect, useState } from "react";
import { Sidebar } from "@/ui/components/Sidebar";
import { ChatInterface } from "@/ui/components/ChatInterface";
import { NewSessionDialog } from "@/ui/components/NewSessionDialog";
import { CouncilPanel } from "@/ui/components/CouncilPanel";
import { Sheet, SheetContent } from "@/ui/components/ui/sheet";
import { Button } from "@/ui/components/ui/button";
import {
  Menu,
  Sun,
  Moon,
  Languages,
  Sparkles,
  FolderOutput,
} from "lucide-react";
import { I18nProvider, useI18n, Locale } from "@/ui/i18n";
import { exportAllSessionsFromApi } from "@/ui/lib/export";
import { ProxyConsole } from "@/ui/proxy/ProxyConsole";

const SettingsWorkspace = lazy(() =>
  import("@/ui/settings/SettingsWorkspace").then((module) => ({
    default: module.SettingsWorkspace,
  })),
);

interface Session {
  id: string;
  name: string;
  createdAt: number;
}

function AppContent() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [isNewSessionOpen, setIsNewSessionOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const initialView: "discuss" | "council" | "proxy" =
    typeof window !== "undefined" &&
    window.location.pathname.startsWith("/proxy")
      ? "proxy"
      : "discuss";
  const [viewMode, setViewMode] = useState<"discuss" | "council" | "proxy">(
    initialView,
  );
  const { t, locale, setLocale } = useI18n();

  const fetchSessions = async () => {
    try {
      const res = await fetch("/api/sessions");
      if (!res.ok) {
        console.warn("Failed to load sessions", res.status);
        setSessions([]);
        setCurrentSessionId(null);
        return;
      }
      const data = await res.json().catch(() => ({ sessions: [] }));
      const list = Array.isArray(data.sessions) ? data.sessions : [];
      setSessions(list);
      if (!currentSessionId && list.length > 0) {
        setCurrentSessionId(list[0].id);
      }
    } catch (err) {
      console.error("Failed to load sessions", err);
      setSessions([]);
      setCurrentSessionId(null);
    }
  };

  useEffect(() => {
    if (viewMode === "proxy") return;
    void fetchSessions();

    // Poll for session list updates? Or use stream?
    // For simplicity, just fetch on mount.
    // In a real app, we'd listen to "session-created" events.
  }, [viewMode]);

  const handleCreateSession = async (data: {
    name: string;
    topic: string;
    models: string[];
  }) => {
    try {
      const res = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        console.error("Failed to create session", res.status);
        return;
      }
      const newSession = await res.json();
      await fetchSessions();
      if (newSession?.session?.id) {
        setCurrentSessionId(newSession.session.id);
      }
    } catch (err) {
      console.error("Failed to create session", err);
    }
  };

  const handleDeleteSession = async (id: string) => {
    try {
      await fetch(`/api/sessions/${id}`, { method: "DELETE" });
    } catch (err) {
      console.error("Failed to delete session", err);
    } finally {
      await fetchSessions();
      if (currentSessionId === id) {
        setCurrentSessionId(null);
      }
    }
  };

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === "light" ? "dark" : "light"));
  };

  const toggleLocale = () => {
    setLocale(locale === "en" ? ("zh" as Locale) : "en");
  };

  const handleExportAll = async () => {
    try {
      await exportAllSessionsFromApi();
    } catch (err) {
      console.error("Failed to export sessions", err);
    }
  };

  const currentSession = sessions.find((s) => s.id === currentSessionId);

  return (
    <div className="flex h-screen overflow-hidden bg-transparent p-4 gap-4 relative">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(59,130,246,0.16),transparent_50%)] opacity-80 blur-3xl" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_80%_10%,rgba(16,185,129,0.14),transparent_50%)] opacity-80 blur-3xl" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_60%_70%,rgba(236,72,153,0.12),transparent_50%)] opacity-60 blur-3xl" />
      {/* Desktop Sidebar */}
      {viewMode === "discuss" && (
        <div className="hidden md:block w-[280px] h-full shrink-0">
          <div className="h-full rounded-2xl border-2 border-[color:var(--neo-border)] neo-surface-strong shadow-neo-lg overflow-hidden">
            <Sidebar
              sessions={sessions}
              currentSessionId={currentSessionId}
              onSelectSession={setCurrentSessionId}
              onCreateSession={() => setIsNewSessionOpen(true)}
              onDeleteSession={(id) => {
                void handleDeleteSession(id);
              }}
            />
          </div>
        </div>
      )}

      {/* Mobile Sidebar */}
      {viewMode === "discuss" && (
        <Sheet open={isMobileMenuOpen} onOpenChange={setIsMobileMenuOpen}>
          <SheetContent
            side="left"
            className="p-0 w-[280px] border-r-0 bg-transparent shadow-none"
          >
            <div className="h-full rounded-r-2xl border-2 border-l-0 border-[color:var(--neo-border)] neo-surface shadow-neo">
              <Sidebar
                sessions={sessions}
                currentSessionId={currentSessionId}
                onSelectSession={(id) => {
                  setCurrentSessionId(id);
                  setIsMobileMenuOpen(false);
                }}
                onCreateSession={() => {
                  setIsNewSessionOpen(true);
                  setIsMobileMenuOpen(false);
                }}
                onDeleteSession={(id) => {
                  void handleDeleteSession(id);
                }}
              />
            </div>
          </SheetContent>
        </Sheet>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col h-full relative min-w-0">
        <div className="fixed left-6 bottom-6 z-30 group flex flex-col items-start gap-2">
          <div className="flex flex-col items-start gap-2 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto translate-y-2 group-hover:translate-y-0 transition-all duration-200">
            <Button
              size="icon"
              variant="ghost"
              className="rounded-full border-2 border-[color:var(--neo-border)] bg-[color:var(--neo-surface)] text-foreground shadow-neo-sm hover:bg-[color:var(--neo-surface-strong)]"
              title={t("exportAll")}
              onClick={() => {
                void handleExportAll();
              }}
            >
              <FolderOutput className="h-4 w-4" />
              <span className="sr-only">{t("exportAll")}</span>
            </Button>
            {viewMode !== "proxy" ? (
              <Button
                size="icon"
                variant="ghost"
                className="rounded-full border-2 border-[color:var(--neo-border)] bg-[color:var(--neo-surface)] text-foreground shadow-neo-sm hover:bg-[color:var(--neo-surface-strong)]"
                title={t("language")}
                onClick={toggleLocale}
              >
                <Languages className="h-4 w-4" />
                <span className="sr-only">{t("language")}</span>
              </Button>
            ) : null}
            <Button
              size="icon"
              variant="ghost"
              onClick={toggleTheme}
              className="rounded-full border-2 border-[color:var(--neo-border)] bg-[color:var(--neo-surface)] text-foreground shadow-neo-sm hover:bg-[color:var(--neo-surface-strong)]"
              title={t("theme")}
            >
              {theme === "light" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
              <span className="sr-only">{t("theme")}</span>
            </Button>
          </div>
          <Button
            size="icon"
            variant="ghost"
            className="rounded-full border-2 border-[color:var(--neo-border)] bg-neo-purple text-black shadow-neo-sm hover:bg-neo-purple/80"
            title="Quick settings"
          >
            <Sparkles className="h-4 w-4" />
            <span className="sr-only">Quick settings</span>
          </Button>
        </div>

        {/* Mobile Menu Trigger */}
        {viewMode === "discuss" && (
          <div className="md:hidden absolute top-3 left-4 z-20">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setIsMobileMenuOpen(true)}
              className="hover:bg-secondary/50 bg-[color:var(--neo-surface)] backdrop-blur-xl border-2 border-[color:var(--neo-border)] shadow-neo-sm text-foreground"
            >
              <Menu className="h-5 w-5" />
            </Button>
          </div>
        )}

        <div className="flex items-center gap-2 mb-3">
          <div className="rounded-full border-2 border-[color:var(--neo-border)] bg-[color:var(--neo-surface)] shadow-neo-sm p-1 inline-flex">
            <Button
              size="sm"
              variant={viewMode === "discuss" ? "default" : "ghost"}
              onClick={() => setViewMode("discuss")}
              className={`rounded-full px-4 ${
                viewMode === "discuss"
                  ? "bg-primary text-primary-foreground"
                  : "text-foreground"
              }`}
            >
              Discuss
            </Button>
            <Button
              size="sm"
              variant={viewMode === "council" ? "default" : "ghost"}
              onClick={() => setViewMode("council")}
              className={`rounded-full px-4 ${
                viewMode === "council"
                  ? "bg-primary text-primary-foreground"
                  : "text-foreground"
              }`}
            >
              Council
            </Button>
            <Button
              size="sm"
              variant={viewMode === "proxy" ? "default" : "ghost"}
              onClick={() => setViewMode("proxy")}
              className={`rounded-full px-4 ${
                viewMode === "proxy"
                  ? "bg-primary text-primary-foreground"
                  : "text-foreground"
              }`}
            >
              Proxy
            </Button>
          </div>
        </div>

        <div className="flex-1 h-full rounded-2xl border-2 border-[color:var(--neo-border)] neo-surface-strong shadow-neo-lg overflow-hidden flex flex-col relative">
          <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_35%_20%,var(--neo-overlay),transparent_55%)]" />
          {viewMode === "proxy" ? (
            <div className="flex-1 overflow-auto p-4">
              <ProxyConsole />
            </div>
          ) : viewMode === "council" ? (
            <div className="flex-1 overflow-auto p-4">
              <CouncilPanel />
            </div>
          ) : currentSessionId && currentSession ? (
            <ChatInterface
              key={currentSessionId} // Force remount on session change
              sessionId={currentSessionId}
              sessionName={currentSession.name}
            />
          ) : (
            <div className="flex-1 flex items-center justify-center text-muted-foreground">
              <div className="text-center p-8">
                <div className="w-20 h-20 bg-gradient-to-br from-primary/10 to-primary/5 rounded-3xl flex items-center justify-center mx-auto mb-6 shadow-inner border border-white/10">
                  <Menu className="h-10 w-10 text-primary/60" />
                </div>
                <h3 className="text-2xl font-semibold mb-3 text-foreground tracking-tight">
                  {t("startDiscussion")}
                </h3>
                <p className="mb-8 max-w-xs mx-auto text-base text-muted-foreground/80">
                  {t("startDiscussionBody")}
                </p>
                <Button
                  onClick={() => setIsNewSessionOpen(true)}
                  size="lg"
                  className="rounded-full px-8 h-12 text-base shadow-lg shadow-primary/30 hover:shadow-primary/40 transition-all hover:scale-105 active:scale-95 bg-gradient-to-r from-primary/90 to-primary/70 text-primary-foreground"
                >
                  {t("startDiscussionCTA")}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {viewMode === "discuss" && (
        <NewSessionDialog
          open={isNewSessionOpen}
          onOpenChange={setIsNewSessionOpen}
          onCreate={(data) => {
            void handleCreateSession(data);
          }}
        />
      )}
    </div>
  );
}

function App() {
  if (
    typeof window !== "undefined" &&
    (window.location.pathname === "/settings" ||
      window.location.pathname.startsWith("/settings/"))
  ) {
    return (
      <Suspense
        fallback={
          <div
            className="settings-workspace settings-workspace--loading"
            data-settings-ui
          >
            <span>正在加载配置编辑器</span>
          </div>
        }
      >
        <SettingsWorkspace />
      </Suspense>
    );
  }

  return (
    <I18nProvider>
      <AppContent />
    </I18nProvider>
  );
}

export default App;
