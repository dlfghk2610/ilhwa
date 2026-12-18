import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import Index from "./pages/Index.tsx";
import Auth from "./pages/Auth.tsx";
import ResetPassword from "./pages/ResetPassword.tsx";
import Bids from "./pages/Bids.tsx";
import Performances from "./pages/Performances.tsx";
import Careers from "./pages/Careers.tsx";
import PersonalHistory from "./pages/PersonalHistory.tsx";
import Overlaps from "./pages/Overlaps.tsx";
import SimilarServices from "./pages/SimilarServices.tsx";
import PerformanceDatabase from "./pages/PerformanceDatabase.tsx";
import ExternalPerformanceDatabase from "./pages/ExternalPerformanceDatabase.tsx";
import PqDevRecords from "./pages/PqDevRecords.tsx";
import PqEducations from "./pages/PqEducations.tsx";
import PqCalculator from "./pages/PqCalculator.tsx";
import PqForms from "./pages/PqForms.tsx";
import CareerHighlight from "./pages/CareerHighlight.tsx";
import AdminUsers from "./pages/AdminUsers.tsx";
import NotFound from "./pages/NotFound.tsx";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <Routes>
          <Route path="/auth" element={<Auth />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/" element={<ProtectedRoute><Index /></ProtectedRoute>} />
          <Route path="/bids" element={<ProtectedRoute><Bids /></ProtectedRoute>} />
          <Route path="/performances" element={<ProtectedRoute><Performances /></ProtectedRoute>} />
          <Route path="/careers" element={<ProtectedRoute><Careers /></ProtectedRoute>} />
          <Route path="/personal-history" element={<ProtectedRoute><PersonalHistory /></ProtectedRoute>} />
          <Route path="/overlaps" element={<ProtectedRoute><Overlaps key="overlaps" /></ProtectedRoute>} />
          <Route path="/overlaps/availability-order" element={<ProtectedRoute><Overlaps key="availability" availability /></ProtectedRoute>} />
          <Route path="/overlaps/financial-certificate" element={<ProtectedRoute><Overlaps key="financial" financial /></ProtectedRoute>} />
          <Route path="/similar-services" element={<ProtectedRoute><SimilarServices /></ProtectedRoute>} />
          <Route path="/performance-database" element={<ProtectedRoute><PerformanceDatabase /></ProtectedRoute>} />
          <Route path="/external-performance-database" element={<ProtectedRoute><ExternalPerformanceDatabase /></ProtectedRoute>} />
          <Route path="/pq-dev-records" element={<ProtectedRoute><PqDevRecords /></ProtectedRoute>} />
          <Route path="/pq-educations" element={<ProtectedRoute><PqEducations /></ProtectedRoute>} />
          <Route path="/pq-calculator" element={<ProtectedRoute><PqCalculator /></ProtectedRoute>} />
          <Route path="/pq-calculator/:projectId" element={<ProtectedRoute><PqCalculator /></ProtectedRoute>} />
          <Route path="/pq-forms" element={<ProtectedRoute><PqForms /></ProtectedRoute>} />
          <Route path="/career-highlight" element={<ProtectedRoute><CareerHighlight /></ProtectedRoute>} />
          <Route path="/admin/users" element={<ProtectedRoute><AdminUsers /></ProtectedRoute>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
