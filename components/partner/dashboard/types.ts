import type { SetupItem } from "@/lib/partner/pms/domain";

export type Property = {
  role?: string;
  permissions?: readonly string[];
  accessRevision?: number;
  pmsState?: string;
  operationsReason?: string | null;
  operationsIssues?: readonly SetupItem[];
  timezone?: string;
  isBookable?: boolean;
  id: string;
  slug?: string;
  name: string;
  propertyType: string;
  status: string;
  approvalStatus: string;
  submittedAt?: string | null;
  rejectionReason: string | null;
  address?: { city?: string; state?: string };
  onboarding?: { currentStep: number; completedSteps?: number[] };
  totalPhysicalRooms?: number;
  currency?: string;
  coverImageUrl?: string | null;
  updatedAt?: string | null;
};

export type DashboardUser = {
  uid: string;
  fullName: string;
  email: string | null;
  photoURL: string | null;
};

export const setupTasks = [
  "Choose property type",
  "Confirm location",
  "Add basic details",
  "Add rooms and rates",
  "Set facilities",
  "Upload photos",
  "Upload ID documents",
  "Review and submit",
];
