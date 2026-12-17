import { useEffect } from "react";
import { Navigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

export const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useAuth();
  const access = useQuery({
    queryKey: ["account-active", user?.id],
    enabled: !!user && !loading,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("is_account_active");
      if (error) throw error;
      return data === true;
    },
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
    retry: false,
  });
  const denied = !!user && (access.isError || access.data === false);
  useEffect(() => {
    if (!denied) return;
    void supabase.auth.signOut();
    toast.error("승인 상태 또는 사용기한을 확인할 수 없습니다. 관리자에게 문의해주세요.");
  }, [denied]);

  if (loading || (user && access.isPending)) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }
  if (!user || denied) return <Navigate to="/auth" replace />;
  return <>{children}</>;
};
