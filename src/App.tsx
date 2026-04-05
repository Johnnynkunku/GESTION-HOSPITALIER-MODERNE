/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, Component } from 'react';
import { 
  GoogleAuthProvider, 
  signInWithPopup, 
  signOut, 
  onAuthStateChanged, 
  User as FirebaseUser 
} from 'firebase/auth';
import { 
  collection, 
  doc, 
  getDoc, 
  setDoc, 
  updateDoc, 
  onSnapshot, 
  query, 
  where, 
  orderBy, 
  limit,
  addDoc, 
  deleteDoc,
  serverTimestamp,
  getDocs,
  arrayUnion,
  increment
} from 'firebase/firestore';
import { 
  Search, 
  Plus, 
  User, 
  LogOut, 
  Activity, 
  Stethoscope, 
  FlaskConical, 
  Pill, 
  History, 
  Calendar, 
  CheckCircle2, 
  Clock, 
  AlertCircle,
  FileText,
  Printer,
  ChevronRight,
  UserPlus,
  Bell,
  LayoutDashboard,
  Menu,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { auth, db } from './firebase';

// --- Types ---

type UserRole = 'admin' | 'doctor' | 'doctor_head' | 'nurse' | 'nurse_head' | 'lab' | 'pharmacy' | 'security';

interface StaffProfile {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  service?: string; // e.g., 'Urgences', 'Pédiatrie', 'Chirurgie', 'Accueil'
  lastLogin: string;
  isClockedIn?: boolean;
  currentShiftId?: string;
  actions: { timestamp: string; action: string }[];
}

interface ServiceTask {
  id: string;
  type: 'consultation' | 'vitals' | 'lab' | 'pharmacy' | 'security_check' | 'other';
  title: string;
  description: string;
  patientId?: string;
  patientName?: string;
  service: string; // The target service
  status: 'pending' | 'in_progress' | 'completed';
  createdAt: string;
  handledBy?: string; // UID of staff member
  handledByName?: string;
  completedAt?: string;
  result?: any;
}

interface Shift {
  id: string;
  uid: string;
  startTime: string;
  endTime?: string;
  totalHours?: number;
}

interface StaffReport {
  id: string;
  staffUid: string;
  staffName: string;
  reporterUid: string;
  reporterName: string;
  date: string;
  type: 'error' | 'commendation' | 'note';
  description: string;
}

// --- Error Handling ---

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: any;
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    (this as any).state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error("ErrorBoundary caught an error", error, errorInfo);
  }

  render() {
    const { hasError, error } = (this as any).state as ErrorBoundaryState;
    if (hasError) {
      let displayMessage = "Une erreur inattendue est survenue.";
      try {
        const parsed = JSON.parse(error.message);
        if (parsed.error && parsed.error.includes("insufficient permissions")) {
          displayMessage = "Erreur de permission Firestore. Veuillez contacter l'administrateur.";
        }
      } catch (e) {
        // Not a JSON error
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
          <div className="max-w-md w-full bg-white rounded-2xl shadow-xl p-8 text-center space-y-6">
            <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto">
              <AlertCircle size={32} />
            </div>
            <h2 className="text-2xl font-bold text-slate-900">Oups !</h2>
            <p className="text-slate-600">{displayMessage}</p>
            <button 
              onClick={() => window.location.reload()}
              className="w-full py-3 bg-blue-600 text-white rounded-xl font-semibold hover:bg-blue-700 transition-colors"
            >
              Recharger l'application
            </button>
          </div>
        </div>
      );
    }

    return ((this as any).props as ErrorBoundaryProps).children;
  }
}

interface Patient {
  id: string;
  name: string;
  dob: string;
  placeOfBirth?: string;
  gender: 'male' | 'female';
  address: string;
  phone: string;
  email?: string;
  alternativeContact?: {
    relationship: 'parent' | 'spouse' | 'sibling' | 'relative' | 'other';
    name: string;
    phone: string;
  };
  bloodType: string;
  allergies: string;
  chronicConditions: string;
}

interface PlannedShift {
  id: string;
  uid: string;
  staffName: string;
  service: string;
  date: string;
  startTime: string;
  endTime: string;
  replacementUid?: string;
  replacementName?: string;
}

interface Visit {
  id: string;
  patientId: string;
  date: any;
  status: 'waiting' | 'vitals_recorded' | 'consultation' | 'lab_pending' | 'lab_completed' | 'diagnosis_ready' | 'prescription_ready' | 'completed';
  vitals?: {
    temp: number;
    bp: string;
    pulse: number;
    weight: number;
  };
  nurseId?: string;
  doctorId?: string;
  consultation?: {
    symptoms: string;
    diagnosis: string;
    notes: string;
  };
  labRequests?: {
    testId: string;
    testName: string;
    status: 'pending' | 'completed';
    result?: string;
  }[];
  currentTaskId?: string;
  isAdministered?: boolean;
  administeredBy?: string;
  administeredAt?: string;
  prescription?: {
    meds: {
      name: string;
      dosage: string;
      frequency: string;
      route?: string;
      available: boolean;
      price: number;
    }[];
    total: number;
  };
}

interface LabTest {
  id: string;
  name: string;
  price: number;
}

interface PharmacyItem {
  id: string;
  name: string;
  price: number;
  available: boolean;
}

// --- Components ---

const LoadingScreen = () => (
  <div className="min-h-screen flex items-center justify-center bg-slate-50">
    <div className="flex flex-col items-center gap-4">
      <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
      <p className="text-slate-600 font-medium animate-pulse">Initialisation de l'Hôpital Providence...</p>
    </div>
  </div>
);

const LoginScreen = ({ onLogin }: { onLogin: () => void }) => (
  <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="max-w-md w-full bg-white rounded-2xl shadow-xl p-8 text-center"
    >
      <div className="w-20 h-20 bg-blue-100 rounded-2xl flex items-center justify-center mx-auto mb-6">
        <Activity className="w-10 h-10 text-blue-600" />
      </div>
      <h1 className="text-3xl font-bold text-slate-900 mb-2">Hôpital Providence</h1>
      <p className="text-slate-500 mb-8">Système de Gestion Hospitalière Intégré</p>
      
      <button 
        onClick={onLogin}
        className="w-full flex items-center justify-center gap-3 bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 px-6 rounded-xl transition-all shadow-lg hover:shadow-blue-200"
      >
        <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" className="w-5 h-5" alt="Google" />
        Se connecter avec Google
      </button>
      
      <p className="mt-6 text-xs text-slate-400">
        Accès réservé au personnel autorisé de l'hôpital.
      </p>
    </motion.div>
  </div>
);

const RoleBadge = ({ role }: { role: UserRole }) => {
  const colors: Record<UserRole, string> = {
    admin: 'bg-purple-100 text-purple-700 border-purple-200',
    doctor: 'bg-blue-100 text-blue-700 border-blue-200',
    doctor_head: 'bg-blue-200 text-blue-800 border-blue-300',
    nurse: 'bg-emerald-100 text-emerald-700 border-emerald-200',
    nurse_head: 'bg-emerald-200 text-emerald-800 border-emerald-300',
    lab: 'bg-amber-100 text-amber-700 border-amber-200',
    pharmacy: 'bg-rose-100 text-rose-700 border-rose-200',
    security: 'bg-slate-100 text-slate-700 border-slate-200',
  };
  return (
    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase ${colors[role]}`}>
      {role.replace('_', ' ')}
    </span>
  );
};

// --- Main Application ---

export default function App() {
  return (
    <ErrorBoundary>
      <HospitalApp />
    </ErrorBoundary>
  );
}

function HospitalApp() {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [staffProfile, setStaffProfile] = useState<StaffProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'dashboard' | 'tasks' | 'security' | 'patients' | 'visits' | 'lab' | 'pharmacy' | 'reports' | 'admin' | 'planning' | 'treatments'>('dashboard');
  
  // State for data
  const [patients, setPatients] = useState<Patient[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [labTests, setLabTests] = useState<LabTest[]>([]);
  const [pharmacyStock, setPharmacyStock] = useState<PharmacyItem[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [plannedShifts, setPlannedShifts] = useState<PlannedShift[]>([]);
  const [staffReports, setStaffReports] = useState<StaffReport[]>([]);
  const [allStaff, setAllStaff] = useState<StaffProfile[]>([]);
  const [serviceTasks, setServiceTasks] = useState<ServiceTask[]>([]);
  
  // UI State
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [showAddPatient, setShowAddPatient] = useState(false);
  const [showAddVisit, setShowAddVisit] = useState(false);

  // --- Auth & Profile ---

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      if (u) {
        setUser(u);
        const docRef = doc(db, 'users', u.uid);
        
        // Use onSnapshot for profile to get real-time updates (like isClockedIn)
        const unsubProfile = onSnapshot(docRef, (snap) => {
          if (snap.exists()) {
            setStaffProfile(snap.data() as StaffProfile);
          }
        });

        const docSnap = await getDoc(docRef);
        if (!docSnap.exists()) {
          const isFirst = (await getDocs(collection(db, 'users'))).empty;
          const newProfile: StaffProfile = {
            uid: u.uid,
            name: u.displayName || 'Utilisateur',
            email: u.email || '',
            role: isFirst ? 'admin' : 'nurse',
            service: isFirst ? 'Administration' : 'Accueil',
            lastLogin: new Date().toISOString(),
            isClockedIn: false,
            actions: [{ timestamp: new Date().toISOString(), action: 'Création du profil' }]
          };
          await setDoc(docRef, newProfile);
        } else {
          await updateDoc(docRef, {
            lastLogin: new Date().toISOString(),
            actions: arrayUnion({
              timestamp: new Date().toISOString(),
              action: 'Connexion à l\'application'
            })
          });
        }
        return () => unsubProfile();
      } else {
        setUser(null);
        setStaffProfile(null);
      }
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  // --- Data Sync ---

  useEffect(() => {
    if (!user || !staffProfile) return;

    // Optimize: Only fetch what's needed for the role if possible, 
    // but for a hospital system, many roles need broad access.
    // We'll use onSnapshot but keep it efficient.

    const unsubPatients = onSnapshot(collection(db, 'patients'), (snap) => {
      setPatients(snap.docs.map(d => d.data() as Patient));
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'patients');
    });

    // For visits, we might want to filter by date or status for performance
    const unsubVisits = onSnapshot(query(collection(db, 'visits'), orderBy('date', 'desc'), limit(50)), (snap) => {
      setVisits(snap.docs.map(d => ({ ...d.data(), id: d.id } as Visit)));
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'visits');
    });

    const unsubLab = onSnapshot(collection(db, 'labTests'), (snap) => {
      setLabTests(snap.docs.map(d => d.data() as LabTest));
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'labTests');
    });

    const unsubPharmacy = onSnapshot(collection(db, 'pharmacyStock'), (snap) => {
      setPharmacyStock(snap.docs.map(d => d.data() as PharmacyItem));
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'pharmacyStock');
    });

    const unsubShifts = onSnapshot(query(collection(db, 'shifts'), where('uid', '==', user.uid), limit(20)), (snap) => {
      setShifts(snap.docs.map(d => d.data() as Shift));
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'shifts');
    });

    const unsubReports = onSnapshot(collection(db, 'staffReports'), (snap) => {
      setStaffReports(snap.docs.map(d => d.data() as StaffReport));
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'staffReports');
    });

    const unsubAllStaff = onSnapshot(collection(db, 'users'), (snap) => {
      setAllStaff(snap.docs.map(d => d.data() as StaffProfile));
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'users');
    });

    const unsubPlannedShifts = onSnapshot(collection(db, 'plannedShifts'), (snap) => {
      setPlannedShifts(snap.docs.map(d => ({ ...d.data(), id: d.id } as PlannedShift)));
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'plannedShifts');
    });

    // Service Tasks: Only listen to tasks for the user's service or all if admin
    const tasksQuery = staffProfile.role === 'admin' 
      ? query(collection(db, 'serviceTasks'), orderBy('createdAt', 'desc'), limit(100))
      : query(collection(db, 'serviceTasks'), where('service', '==', staffProfile.service), orderBy('createdAt', 'desc'), limit(100));

    const unsubTasks = onSnapshot(tasksQuery, (snap) => {
      setServiceTasks(snap.docs.map(d => ({ ...d.data(), id: d.id } as ServiceTask)));
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'serviceTasks');
    });

    return () => {
      unsubPatients();
      unsubVisits();
      unsubLab();
      unsubPharmacy();
      unsubShifts();
      unsubReports();
      unsubAllStaff();
      unsubPlannedShifts();
      unsubTasks();
    };
  }, [user, staffProfile?.role, staffProfile?.service]);

  // --- Handlers ---

  const handleClockInOut = async () => {
    if (!user || !staffProfile) return;

    const userRef = doc(db, 'users', user.uid);
    const now = new Date().toISOString();

    if (staffProfile.isClockedIn && staffProfile.currentShiftId) {
      // Clock Out
      const shiftRef = doc(db, 'shifts', staffProfile.currentShiftId);
      const shiftSnap = await getDoc(shiftRef);
      if (shiftSnap.exists()) {
        const shiftData = shiftSnap.data() as Shift;
        const start = new Date(shiftData.startTime);
        const end = new Date(now);
        const hours = (end.getTime() - start.getTime()) / (1000 * 60 * 60);
        
        await updateDoc(shiftRef, {
          endTime: now,
          totalHours: hours
        });
      }
      await updateDoc(userRef, {
        isClockedIn: false,
        currentShiftId: null,
        actions: arrayUnion({ timestamp: now, action: 'Fin de service (Clock Out)' })
      });
    } else {
      // Clock In
      const newShiftRef = doc(collection(db, 'shifts'));
      const newShift: Shift = {
        id: newShiftRef.id,
        uid: user.uid,
        startTime: now
      };
      await setDoc(newShiftRef, newShift);
      await updateDoc(userRef, {
        isClockedIn: true,
        currentShiftId: newShiftRef.id,
        actions: arrayUnion({ timestamp: now, action: 'Début de service (Clock In)' })
      });
    }
  };

  const handleLogin = async () => {
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(auth, provider);
    } catch (error) {
      console.error("Login Error", error);
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
  };

  const logAction = async (action: string) => {
    if (!user) return;
    await updateDoc(doc(db, 'users', user.uid), {
      actions: arrayUnion({
        timestamp: new Date().toISOString(),
        action
      })
    });
  };

  const createServiceTask = async (task: Omit<ServiceTask, 'id' | 'createdAt' | 'status'>) => {
    const newTask: Omit<ServiceTask, 'id'> = {
      ...task,
      status: 'pending',
      createdAt: new Date().toISOString()
    };
    try {
      const docRef = await addDoc(collection(db, 'serviceTasks'), newTask);
      return docRef.id;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'serviceTasks');
      return null;
    }
  };

  const completeTask = async (taskId: string) => {
    if (!taskId) return;
    const taskRef = doc(db, 'serviceTasks', taskId);
    try {
      await updateDoc(taskRef, {
        status: 'completed',
        completedAt: new Date().toISOString()
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `serviceTasks/${taskId}`);
    }
  };

  const handleTakeTask = async (taskId: string) => {
    if (!user || !staffProfile) return;
    const task = serviceTasks.find(t => t.id === taskId);
    if (task?.status === 'in_progress' && task.handledBy !== user.uid) {
      alert('Cette tâche est déjà prise en charge par un autre collègue.');
      return;
    }
    const taskRef = doc(db, 'serviceTasks', taskId);
    try {
      await updateDoc(taskRef, {
        status: 'in_progress',
        handledBy: user.uid,
        handledByName: staffProfile.name
      });
      await logAction(`Prise en charge de la tâche ${taskId}`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `serviceTasks/${taskId}`);
    }
  };

  const handleCompleteTask = async (taskId: string) => {
    if (!user) return;
    const taskRef = doc(db, 'serviceTasks', taskId);
    try {
      await updateDoc(taskRef, {
        status: 'completed',
        completedAt: new Date().toISOString()
      });
      await logAction(`Tâche ${taskId} résolue`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `serviceTasks/${taskId}`);
    }
  };

  const calculateAge = (dob: string) => {
    const birthDate = new Date(dob);
    const today = new Date();
    let age = today.getFullYear() - birthDate.getFullYear();
    const m = today.getMonth() - birthDate.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
      age--;
    }
    return age;
  };

  const generatePatientId = () => {
    const year = new Date().getFullYear();
    const random = Math.random().toString(36).substr(2, 6).toUpperCase();
    return `PAT-${year}-${random}`;
  };

  // --- Views ---

  const DashboardView = () => {
    const today = new Date().toISOString().split('T')[0];
    
    const myVisitsToday = visits.filter(v => {
      const visitDate = new Date(v.date).toISOString().split('T')[0];
      return visitDate === today && (v.doctorId === user?.uid || v.nurseId === user?.uid);
    });

    const myMonthlyShifts = shifts.filter(s => {
      const shiftMonth = new Date(s.startTime).getMonth();
      const currentMonth = new Date().getMonth();
      return shiftMonth === currentMonth;
    });

    const totalMonthlyHours = myMonthlyShifts.reduce((acc, s) => acc + (s.totalHours || 0), 0);

    const pendingTasks = serviceTasks.filter(t => t.status === 'pending');
    const myActiveTasks = serviceTasks.filter(t => t.status === 'in_progress' && t.handledBy === user?.uid);

    const nextShift = plannedShifts
      .filter(s => s.uid === user?.uid && s.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date))[0];

    const stats = [
      { label: 'Patients Totaux', value: patients.length, icon: User, color: 'bg-blue-500' },
      { label: 'Tâches en attente', value: pendingTasks.length, icon: AlertCircle, color: 'bg-amber-500' },
      { label: 'Mes Tâches Actives', value: myActiveTasks.length, icon: CheckCircle2, color: 'bg-emerald-500' },
      { label: 'Heures (Ce Mois)', value: totalMonthlyHours.toFixed(1) + 'h', icon: Clock, color: 'bg-purple-500' },
    ];

    return (
      <div className="space-y-6">
        {/* Clock In/Out Banner */}
        <div className={`p-6 rounded-2xl border flex flex-col md:flex-row items-center justify-between gap-4 ${staffProfile?.isClockedIn ? 'bg-green-50 border-green-100' : 'bg-slate-100 border-slate-200'}`}>
          <div className="flex items-center gap-4">
            <div className={`p-3 rounded-xl ${staffProfile?.isClockedIn ? 'bg-green-500' : 'bg-slate-400'} text-white`}>
              <Clock className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900">
                {staffProfile?.isClockedIn ? 'Vous êtes actuellement en service' : 'Vous êtes hors service'}
              </h3>
              <p className="text-sm text-slate-500">
                {staffProfile?.isClockedIn ? `Débuté à ${new Date(shifts.find(s => s.id === staffProfile.currentShiftId)?.startTime || '').toLocaleTimeString()}` : 'N\'oubliez pas de pointer à votre arrivée.'}
              </p>
            </div>
          </div>
          <button 
            onClick={handleClockInOut}
            className={`px-8 py-3 rounded-xl font-bold transition-all shadow-lg ${staffProfile?.isClockedIn ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-100' : 'bg-green-600 hover:bg-green-700 text-white shadow-green-100'}`}
          >
            {staffProfile?.isClockedIn ? 'Terminer le Service' : 'Commencer le Service'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {stats.map((stat, i) => (
            <motion.div 
              key={i}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.1 }}
              className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 flex items-center gap-4"
            >
              <div className={`${stat.color} p-3 rounded-xl text-white`}>
                <stat.icon className="w-6 h-6" />
              </div>
              <div>
                <p className="text-sm text-slate-500 font-medium">{stat.label}</p>
                <p className="text-2xl font-bold text-slate-900">{stat.value}</p>
              </div>
            </motion.div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            {/* Next Planned Shift */}
            {nextShift && (
              <div className="bg-blue-600 rounded-2xl shadow-lg p-6 text-white relative overflow-hidden">
                <div className="absolute top-0 right-0 p-8 opacity-10">
                  <Calendar className="w-32 h-32" />
                </div>
                <div className="relative z-10">
                  <p className="text-blue-100 text-xs font-bold uppercase tracking-wider mb-2">Votre Prochain Service</p>
                  <h3 className="text-2xl font-bold mb-4">
                    {new Date(nextShift.date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}
                  </h3>
                  <div className="flex items-center gap-6">
                    <div className="flex items-center gap-2">
                      <Clock className="w-5 h-5 text-blue-200" />
                      <span className="font-bold">{nextShift.startTime} - {nextShift.endTime}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Activity className="w-5 h-5 text-blue-200" />
                      <span className="font-bold">{nextShift.service}</span>
                    </div>
                  </div>
                  {nextShift.replacementName && (
                    <p className="mt-4 text-sm bg-blue-500/50 p-2 rounded-lg inline-block">
                      <span className="font-bold">Remplacement:</span> {nextShift.replacementName}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Service Tasks for the current service */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
              <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-blue-50/50">
                <div className="flex items-center gap-2">
                  <Bell className="w-5 h-5 text-blue-600" />
                  <h3 className="font-bold text-slate-900">Tâches du Service: {staffProfile?.service}</h3>
                </div>
                <button onClick={() => setActiveTab('tasks')} className="text-xs text-blue-600 font-bold hover:underline">Voir tout</button>
              </div>
              <div className="divide-y divide-slate-50">
                {pendingTasks.length === 0 && myActiveTasks.length === 0 ? (
                  <div className="p-8 text-center text-slate-400">Aucune tâche en attente pour votre service.</div>
                ) : (
                  [...myActiveTasks, ...pendingTasks].slice(0, 5).map((task) => (
                    <div key={task.id} className="p-4 flex items-center justify-between hover:bg-slate-50 transition-colors">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center ${task.status === 'in_progress' ? 'bg-amber-100 text-amber-600' : 'bg-blue-100 text-blue-600'}`}>
                          {task.type === 'consultation' ? <Stethoscope className="w-5 h-5" /> : <Activity className="w-5 h-5" />}
                        </div>
                        <div>
                          <p className="font-medium text-slate-900">{task.title}</p>
                          <p className="text-xs text-slate-500">{task.patientName || 'N/A'}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {task.status === 'in_progress' ? (
                          <span className="text-[10px] font-bold text-amber-600 bg-amber-50 px-2 py-1 rounded-full uppercase">
                            En cours par {task.handledByName === staffProfile?.name ? 'vous' : task.handledByName}
                          </span>
                        ) : (
                          <button 
                            onClick={() => handleTakeTask(task.id)}
                            className="bg-blue-600 text-white px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-blue-700"
                          >
                            Prendre en charge
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* My Cases Today */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
              <div className="p-4 border-b border-slate-100 flex justify-between items-center">
                <h3 className="font-bold text-slate-900">Mes Cas d'Aujourd'hui</h3>
                <button onClick={() => setActiveTab('visits')} className="text-sm text-blue-600 hover:underline">Voir historique</button>
              </div>
              <div className="divide-y divide-slate-50">
                {myVisitsToday.length === 0 ? (
                  <div className="p-8 text-center text-slate-400">Vous n'avez pas encore assisté de patients aujourd'hui.</div>
                ) : (
                  myVisitsToday.map((visit) => {
                    const patient = patients.find(p => p.id === visit.patientId);
                    return (
                      <div key={visit.id} className="p-4 flex items-center justify-between hover:bg-slate-50 transition-colors">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-slate-100 rounded-full flex items-center justify-center">
                            <User className="w-5 h-5 text-slate-500" />
                          </div>
                          <div>
                            <p className="font-medium text-slate-900">{patient?.name}</p>
                            <p className="text-xs text-slate-500">{new Date(visit.date).toLocaleTimeString()}</p>
                          </div>
                        </div>
                        <span className={`px-2 py-1 rounded-lg text-xs font-medium ${
                          visit.status === 'completed' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
                        }`}>
                          {visit.status.replace('_', ' ')}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          <div className="space-y-6">
            {/* Monthly Hours Summary */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
              <h3 className="font-bold text-slate-900 mb-4">Récapitulatif Mensuel</h3>
              <div className="space-y-4">
                <div className="flex justify-between items-center p-3 bg-slate-50 rounded-xl">
                  <span className="text-sm text-slate-600">Heures travaillées</span>
                  <span className="font-bold text-slate-900">{totalMonthlyHours.toFixed(1)}h</span>
                </div>
                <div className="flex justify-between items-center p-3 bg-slate-50 rounded-xl">
                  <span className="text-sm text-slate-600">Jours de service</span>
                  <span className="font-bold text-slate-900">{new Set(myMonthlyShifts.map(s => s.startTime.split('T')[0])).size}j</span>
                </div>
              </div>
            </div>

            {/* Reports/Errors for the user */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
              <h3 className="font-bold text-slate-900 mb-4">Notifications & Rapports</h3>
              <div className="space-y-4">
                {staffReports.filter(r => r.staffUid === user?.uid).slice(-3).reverse().map((report, i) => (
                  <div key={i} className={`p-3 rounded-xl border ${report.type === 'error' ? 'bg-rose-50 border-rose-100' : 'bg-blue-50 border-blue-100'}`}>
                    <div className="flex items-center gap-2 mb-1">
                      {report.type === 'error' ? <AlertCircle className="w-4 h-4 text-rose-600" /> : <CheckCircle2 className="w-4 h-4 text-blue-600" />}
                      <span className={`text-xs font-bold uppercase ${report.type === 'error' ? 'text-rose-600' : 'text-blue-600'}`}>
                        {report.type === 'error' ? 'Erreur de Service' : 'Note de Service'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 mb-1">{report.description}</p>
                    <p className="text-[10px] text-slate-400">Par {report.reporterName} le {new Date(report.date).toLocaleDateString()}</p>
                  </div>
                ))}
                {staffReports.filter(r => r.staffUid === user?.uid).length === 0 && (
                  <p className="text-sm text-slate-400 text-center py-4">Aucun rapport récent.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const TasksView = () => {
    const [showAddTask, setShowAddTask] = useState(false);
    const pending = serviceTasks.filter(t => t.status === 'pending');
    const inProgress = serviceTasks.filter(t => t.status === 'in_progress');
    const completed = serviceTasks.filter(t => t.status === 'completed');

    const services = ['Administration', 'Accueil', 'Urgences', 'Pédiatrie', 'Chirurgie', 'Radiologie', 'Laboratoire', 'Pharmacie', 'Sécurité'];

    return (
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <h3 className="text-lg font-bold text-slate-900">Gestion des Tâches & Flux</h3>
          <button 
            onClick={() => setShowAddTask(true)}
            className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-xl font-bold hover:bg-blue-700 transition-all shadow-lg shadow-blue-100"
          >
            <Plus className="w-4 h-4" /> Nouvelle Tâche / Message
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Pending Column */}
          <div className="space-y-4">
            <div className="flex items-center justify-between p-2 bg-slate-100 rounded-xl">
              <h3 className="font-bold text-slate-700 text-sm flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-blue-500"></div> En attente
              </h3>
              <span className="text-xs font-bold text-slate-400">{pending.length}</span>
            </div>
            <div className="space-y-3">
              {pending.map(task => (
                <motion.div 
                  layoutId={task.id}
                  key={task.id} 
                  className="bg-white p-4 rounded-xl shadow-sm border border-slate-100 space-y-3"
                >
                  <div className="flex justify-between items-start">
                    <span className="text-[10px] font-bold uppercase bg-blue-50 text-blue-600 px-2 py-0.5 rounded-full">
                      {task.type}
                    </span>
                    <p className="text-[10px] text-slate-400">{new Date(task.createdAt).toLocaleTimeString()}</p>
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-900 text-sm">{task.title}</h4>
                    <p className="text-xs text-slate-500">{task.description}</p>
                  </div>
                  {task.patientName && (
                    <div className="flex items-center gap-2 p-2 bg-slate-50 rounded-lg">
                      <User className="w-3 h-3 text-slate-400" />
                      <span className="text-[10px] font-medium text-slate-600">{task.patientName}</span>
                    </div>
                  )}
                  <button 
                    onClick={() => handleTakeTask(task.id)}
                    className="w-full py-2 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 transition-colors"
                  >
                    Prendre en charge
                  </button>
                </motion.div>
              ))}
            </div>
          </div>

          {/* In Progress Column */}
          <div className="space-y-4">
            <div className="flex items-center justify-between p-2 bg-amber-50 rounded-xl">
              <h3 className="font-bold text-amber-700 text-sm flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-amber-500"></div> En cours
              </h3>
              <span className="text-xs font-bold text-amber-400">{inProgress.length}</span>
            </div>
            <div className="space-y-3">
              {inProgress.map(task => (
                <motion.div 
                  layoutId={task.id}
                  key={task.id} 
                  className="bg-white p-4 rounded-xl shadow-sm border border-amber-100 space-y-3 relative overflow-hidden"
                >
                  <div className="absolute top-0 left-0 w-1 h-full bg-amber-500"></div>
                  <div className="flex justify-between items-start">
                    <span className="text-[10px] font-bold uppercase bg-amber-50 text-amber-600 px-2 py-0.5 rounded-full">
                      {task.type}
                    </span>
                    <p className="text-[10px] text-slate-400">{new Date(task.createdAt).toLocaleTimeString()}</p>
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-900 text-sm">{task.title}</h4>
                    <p className="text-xs text-slate-500">{task.description}</p>
                  </div>
                  <div className="flex items-center gap-2 p-2 bg-amber-50/50 rounded-lg">
                    <div className="w-5 h-5 bg-amber-500 rounded-full flex items-center justify-center text-[10px] text-white font-bold">
                      {task.handledByName?.charAt(0)}
                    </div>
                    <span className="text-[10px] font-medium text-amber-700">Géré par {task.handledByName}</span>
                  </div>
                  {task.handledBy === user?.uid && (
                    <button 
                      onClick={() => handleCompleteTask(task.id)}
                      className="w-full py-2 bg-emerald-600 text-white rounded-lg text-xs font-bold hover:bg-emerald-700 transition-colors"
                    >
                      Marquer comme résolu
                    </button>
                  )}
                </motion.div>
              ))}
            </div>
          </div>

          {/* Resolved Column */}
          <div className="space-y-4">
            <div className="flex items-center justify-between p-2 bg-emerald-50 rounded-xl">
              <h3 className="font-bold text-emerald-700 text-sm flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-emerald-500"></div> Résolu
              </h3>
              <span className="text-xs font-bold text-emerald-400">{completed.length}</span>
            </div>
            <div className="space-y-3">
              {completed.slice(0, 10).map(task => (
                <div key={task.id} className="bg-white p-4 rounded-xl shadow-sm border border-slate-100 space-y-2 opacity-75">
                  <div className="flex justify-between items-start">
                    <span className="text-[10px] font-bold uppercase bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">
                      {task.type}
                    </span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  </div>
                  <h4 className="font-bold text-slate-900 text-sm line-through">{task.title}</h4>
                  <p className="text-[10px] text-slate-400">Résolu par {task.handledByName} le {new Date(task.completedAt || '').toLocaleDateString()}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Add Task Modal */}
        <AnimatePresence>
          {showAddTask && (
            <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
              >
                <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                  <h3 className="text-xl font-bold text-slate-900">Nouvelle Tâche / Message</h3>
                  <button onClick={() => setShowAddTask(false)} className="text-slate-400 hover:text-slate-600">
                    <LogOut className="w-6 h-6" />
                  </button>
                </div>
                <form className="p-6 space-y-4" onSubmit={async (e) => {
                  e.preventDefault();
                  const formData = new FormData(e.currentTarget);
                  await createServiceTask({
                    type: formData.get('type') as any,
                    title: formData.get('title') as string,
                    description: formData.get('description') as string,
                    service: formData.get('service') as string,
                    patientName: formData.get('patientName') as string || undefined
                  });
                  setShowAddTask(false);
                }}>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-slate-700">Type</label>
                    <select name="type" className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500">
                      <option value="other">Message / Autre</option>
                      <option value="consultation">Consultation</option>
                      <option value="vitals">Signes Vitaux</option>
                      <option value="lab">Laboratoire</option>
                      <option value="pharmacy">Pharmacie</option>
                      <option value="security_check">Sécurité / Contrôle</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-slate-700">Service Destinataire</label>
                    <select name="service" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500">
                      {services.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-slate-700">Titre / Objet</label>
                    <input name="title" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-slate-700">Description</label>
                    <textarea name="description" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 h-24" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-slate-700">Patient (Optionnel)</label>
                    <input name="patientName" placeholder="Nom du patient si applicable" className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                  </div>
                  <div className="flex justify-end gap-3 pt-4">
                    <button type="button" onClick={() => setShowAddTask(false)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg">Annuler</button>
                    <button type="submit" className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">Envoyer</button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  const PatientsView = () => {
    const [filter, setFilter] = useState<'all' | 'new' | 'old'>('all');

    const filteredPatients = patients.filter(p => {
      const matchesSearch = p.name.toLowerCase().includes(searchQuery.toLowerCase()) || p.id.toLowerCase().includes(searchQuery.toLowerCase());
      if (filter === 'new') {
        const patientVisits = visits.filter(v => v.patientId === p.id);
        return matchesSearch && patientVisits.length <= 1;
      }
      if (filter === 'old') {
        const patientVisits = visits.filter(v => v.patientId === p.id);
        return matchesSearch && patientVisits.length > 1;
      }
      return matchesSearch;
    });

    return (
      <div className="space-y-6">
        <div className="flex flex-col md:flex-row gap-4 justify-between items-center">
          <div className="relative w-full md:w-96">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
            <input 
              type="text" 
              placeholder="Rechercher par nom ou ID..."
              className="w-full pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-2">
            <div className="flex bg-white border border-slate-200 rounded-xl p-1">
              <button 
                onClick={() => setFilter('all')}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${filter === 'all' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-50'}`}
              >
                Tous
              </button>
              <button 
                onClick={() => setFilter('new')}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${filter === 'new' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-50'}`}
              >
                Nouveaux
              </button>
              <button 
                onClick={() => setFilter('old')}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${filter === 'old' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-50'}`}
              >
                Anciens
              </button>
            </div>
            <button 
              onClick={() => setShowAddPatient(true)}
              className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl transition-all"
            >
              <UserPlus className="w-5 h-5" />
              Nouveau Patient
            </button>
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100">
                  <th className="p-4 text-sm font-semibold text-slate-600">ID Patient</th>
                  <th className="p-4 text-sm font-semibold text-slate-600">Nom Complet</th>
                  <th className="p-4 text-sm font-semibold text-slate-600">Âge / Sexe</th>
                  <th className="p-4 text-sm font-semibold text-slate-600">Contact</th>
                  <th className="p-4 text-sm font-semibold text-slate-600">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {filteredPatients.map((patient) => (
                  <tr key={patient.id} className="hover:bg-slate-50 transition-colors">
                    <td className="p-4 font-mono text-xs font-semibold text-blue-600">{patient.id}</td>
                    <td className="p-4 font-medium text-slate-900">{patient.name}</td>
                    <td className="p-4 text-sm text-slate-600">
                      {calculateAge(patient.dob)} ans / {patient.gender === 'male' ? 'H' : patient.gender === 'female' ? 'F' : 'A'}
                    </td>
                    <td className="p-4 text-sm text-slate-600">{patient.phone}</td>
                    <td className="p-4">
                      <button 
                        onClick={() => {
                          setSelectedPatient(patient);
                          setShowAddVisit(true);
                        }}
                        className="text-blue-600 hover:text-blue-800 font-medium text-sm flex items-center gap-1"
                      >
                        Nouvelle Visite <ChevronRight className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden divide-y divide-slate-100">
            {filteredPatients.map((patient) => (
              <div key={patient.id} className="p-4 space-y-3">
                <div className="flex justify-between items-start">
                  <div>
                    <p className="font-bold text-slate-900">{patient.name}</p>
                    <p className="text-xs font-mono text-blue-600">{patient.id}</p>
                  </div>
                  <span className="text-xs bg-slate-100 px-2 py-1 rounded-lg font-medium text-slate-600">
                    {calculateAge(patient.dob)} ans / {patient.gender === 'male' ? 'H' : 'F'}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-sm text-slate-500">
                  <Activity size={14} />
                  <span>{patient.phone}</span>
                </div>
                <button 
                  onClick={() => {
                    setSelectedPatient(patient);
                    setShowAddVisit(true);
                  }}
                  className="w-full py-2 bg-blue-50 text-blue-600 rounded-lg font-bold text-sm flex items-center justify-center gap-2"
                >
                  Nouvelle Visite <Plus className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Add Patient Modal */}
        <AnimatePresence>
          {showAddPatient && (
            <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden max-h-[90vh] flex flex-col"
              >
                <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-blue-600 text-white">
                  <h3 className="text-xl font-bold">Enregistrer un Nouveau Patient</h3>
                  <button onClick={() => setShowAddPatient(false)} className="text-white/80 hover:text-white">
                    <LogOut className="w-6 h-6" />
                  </button>
                </div>
                <form className="p-6 space-y-6 overflow-y-auto" onSubmit={async (e) => {
                  e.preventDefault();
                  const formData = new FormData(e.currentTarget);
                  const patientId = `PAT-${Math.random().toString(36).substr(2, 6).toUpperCase()}`;
                  const newPatient: Patient = {
                    id: patientId,
                    name: formData.get('name') as string,
                    dob: formData.get('dob') as string,
                    placeOfBirth: formData.get('placeOfBirth') as string,
                    gender: formData.get('gender') as any,
                    address: formData.get('address') as string,
                    phone: formData.get('phone') as string,
                    email: formData.get('email') as string,
                    alternativeContact: {
                      relationship: formData.get('altRel') as any,
                      name: formData.get('altName') as string,
                      phone: formData.get('altPhone') as string,
                    },
                    bloodType: formData.get('bloodType') as string,
                    allergies: formData.get('allergies') as string,
                    chronicConditions: formData.get('chronicConditions') as string,
                  };
                  try {
                    await setDoc(doc(db, 'patients', newPatient.id), newPatient);
                    await logAction(`Nouveau patient enregistré: ${newPatient.name} (${newPatient.id})`);
                    setShowAddPatient(false);
                    alert(`Patient enregistré avec succès. ID Unique: ${newPatient.id}`);
                  } catch (error) {
                    handleFirestoreError(error, OperationType.CREATE, `patients/${newPatient.id}`);
                  }
                }}>
                  <div className="space-y-4">
                    <h4 className="font-bold text-slate-800 border-b pb-2">Identité du Patient</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Nom Complet</label>
                        <input name="name" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                      </div>
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Genre</label>
                        <select name="gender" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500">
                          <option value="male">Masculin</option>
                          <option value="female">Féminin</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Date de Naissance</label>
                        <input 
                          name="dob" 
                          type="date" 
                          required 
                          className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                          onChange={(e) => {
                            const age = calculateAge(e.target.value);
                            const ageDisplay = document.getElementById('age-display');
                            if (ageDisplay) ageDisplay.innerText = `Âge calculé: ${age} ans`;
                          }}
                        />
                        <p id="age-display" className="text-xs text-blue-600 font-medium mt-1"></p>
                      </div>
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Lieu de Naissance</label>
                        <input name="placeOfBirth" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <h4 className="font-bold text-slate-800 border-b pb-2">Coordonnées</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Téléphone</label>
                        <input name="phone" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                      </div>
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Adresse Email</label>
                        <input name="email" type="email" className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                      </div>
                      <div className="md:col-span-2 space-y-1">
                        <label className="text-sm font-medium text-slate-700">Adresse Complète</label>
                        <input name="address" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <h4 className="font-bold text-slate-800 border-b pb-2">Personne Alternative (Contact d'urgence)</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Lien de Parenté</label>
                        <select name="altRel" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500">
                          <option value="parent">Parent</option>
                          <option value="spouse">Conjoint(e)</option>
                          <option value="sibling">Frère / Sœur</option>
                          <option value="relative">Proche Parent</option>
                          <option value="other">Autre</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Nom Complet</label>
                        <input name="altName" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                      </div>
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Téléphone</label>
                        <input name="altPhone" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <h4 className="font-bold text-slate-800 border-b pb-2">Informations Médicales</h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Groupe Sanguin</label>
                        <input name="bloodType" className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                      </div>
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Allergies</label>
                        <input name="allergies" className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                      </div>
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Maladies Chroniques</label>
                        <input name="chronicConditions" className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end gap-3 pt-6 border-t">
                    <button type="button" onClick={() => setShowAddPatient(false)} className="px-6 py-2 text-slate-600 hover:bg-slate-100 rounded-xl font-medium">Annuler</button>
                    <button type="submit" className="px-8 py-2 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 shadow-lg shadow-blue-200">Soumettre et Générer ID</button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Add Visit Modal */}
        <AnimatePresence>
          {showAddVisit && selectedPatient && (
            <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden"
              >
                <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                  <h3 className="text-xl font-bold text-slate-900">Nouvelle Visite: {selectedPatient.name}</h3>
                  <button onClick={() => setShowAddVisit(false)} className="text-slate-400 hover:text-slate-600">
                    <LogOut className="w-6 h-6" />
                  </button>
                </div>
                <form className="p-6 space-y-4" onSubmit={async (e) => {
                  e.preventDefault();
                  const formData = new FormData(e.currentTarget);
                  // Find available doctors in the same service
                  const doctorsInService = allStaff.filter(s => 
                    (s.role === 'doctor' || s.role === 'doctor_head') && 
                    s.service === (staffProfile?.service || 'Urgences')
                  );
                  
                  // Count active visits for each doctor
                  const doctorWorkloads = doctorsInService.map(d => {
                    const activeVisits = visits.filter(v => v.doctorId === d.uid && v.status !== 'completed');
                    return { uid: d.uid, name: d.name, count: activeVisits.length };
                  });
                  
                  // Pick the one with the least workload
                  const bestDoctor = doctorWorkloads.sort((a, b) => a.count - b.count)[0];
                  
                  const newVisit: any = {
                    patientId: selectedPatient.id,
                    date: new Date().toISOString(),
                    status: 'waiting',
                    nurseId: user?.uid,
                    doctorId: bestDoctor?.uid || null,
                    vitals: {
                      temp: parseFloat(formData.get('temp') as string),
                      bp: formData.get('bp') as string,
                      pulse: parseInt(formData.get('pulse') as string),
                      weight: parseFloat(formData.get('weight') as string),
                    }
                  };
                  const visitRef = await addDoc(collection(db, 'visits'), newVisit);
                  
                  // Create a task for doctors
                  const taskId = await createServiceTask({
                    type: 'consultation',
                    title: `Consultation: ${selectedPatient.name}`,
                    description: `Signes vitaux pris: ${newVisit.vitals.temp}°C, ${newVisit.vitals.bp}. Assigné à Dr. ${bestDoctor?.name || 'Libre'}.`,
                    patientId: selectedPatient.id,
                    patientName: selectedPatient.name,
                    service: staffProfile?.service || 'Urgences',
                    handledBy: bestDoctor?.uid
                  });

                  await updateDoc(doc(db, 'visits', visitRef.id), {
                    currentTaskId: taskId
                  });

                  await logAction(`Signes vitaux enregistrés pour ${selectedPatient.name}`);
                  setShowAddVisit(false);
                  setSelectedPatient(null);
                }}>
                  <p className="text-sm text-slate-500 mb-4">Veuillez prélever les informations vitales avant d'envoyer vers un docteur.</p>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-slate-700">Température (°C)</label>
                      <input name="temp" type="number" step="0.1" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-slate-700">Tension Artérielle</label>
                      <input name="bp" placeholder="120/80" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-slate-700">Pouls (bpm)</label>
                      <input name="pulse" type="number" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-slate-700">Poids (kg)</label>
                      <input name="weight" type="number" step="0.1" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                    </div>
                  </div>
                  <div className="flex justify-end gap-3 pt-4">
                    <button type="button" onClick={() => setShowAddVisit(false)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg">Annuler</button>
                    <button type="submit" className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">Enregistrer & Envoyer</button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  const PlanningView = () => {
    const [showAddPlanning, setShowAddPlanning] = useState(false);
    const [selectedMonth, setSelectedMonth] = useState(new Date().toISOString().slice(0, 7)); // YYYY-MM
    const isHead = staffProfile?.role === 'doctor_head' || staffProfile?.role === 'nurse_head' || staffProfile?.role === 'admin';

    const filteredPlanning = plannedShifts.filter(s => s.date.startsWith(selectedMonth));
    const services = Array.from(new Set(allStaff.map(s => s.service).filter(Boolean))) as string[];

    return (
      <div className="space-y-6">
        <div className="flex flex-col md:flex-row gap-4 justify-between items-center">
          <div className="flex items-center gap-4">
            <h2 className="text-2xl font-bold text-slate-900">Planning Mensuel</h2>
            <input 
              type="month" 
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="p-2 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          {isHead && (
            <button 
              onClick={() => setShowAddPlanning(true)}
              className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl transition-all"
            >
              <Calendar className="w-5 h-5" />
              Établir un Planning
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-8">
          {services.map(service => {
            const servicePlanning = filteredPlanning.filter(p => p.service === service);
            if (servicePlanning.length === 0) return null;

            return (
              <div key={service} className="space-y-4">
                <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                  <div className="w-2 h-6 bg-blue-600 rounded-full"></div>
                  Service: {service}
                </h3>
                <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-100">
                          <th className="p-4 text-sm font-semibold text-slate-600">Date</th>
                          <th className="p-4 text-sm font-semibold text-slate-600">Personnel</th>
                          <th className="p-4 text-sm font-semibold text-slate-600">Horaires</th>
                          <th className="p-4 text-sm font-semibold text-slate-600">Remplaçant</th>
                          {isHead && <th className="p-4 text-sm font-semibold text-slate-600">Actions</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {servicePlanning.sort((a, b) => a.date.localeCompare(b.date)).map((p) => (
                          <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                            <td className="p-4 text-sm font-medium text-slate-900">
                              {new Date(p.date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}
                            </td>
                            <td className="p-4 text-sm text-slate-600 font-medium">{p.staffName}</td>
                            <td className="p-4 text-sm text-slate-600">
                              <span className="bg-blue-50 text-blue-700 px-2 py-1 rounded-lg font-bold">
                                {p.startTime} - {p.endTime}
                              </span>
                            </td>
                            <td className="p-4 text-sm text-slate-600">
                              {p.replacementName ? (
                                <span className="flex items-center gap-1 text-emerald-600 font-medium">
                                  <RefreshCw size={14} /> {p.replacementName}
                                </span>
                              ) : (
                                <span className="text-slate-400 italic">Aucun</span>
                              )}
                            </td>
                            {isHead && (
                              <td className="p-4">
                                <button 
                                  onClick={async () => {
                                    if (window.confirm('Supprimer ce planning ?')) {
                                      await deleteDoc(doc(db, 'plannedShifts', p.id));
                                      await logAction(`Planning supprimé pour ${p.staffName} le ${p.date}`);
                                    }
                                  }}
                                  className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Cards */}
                  <div className="md:hidden divide-y divide-slate-100">
                    {servicePlanning.sort((a, b) => a.date.localeCompare(b.date)).map((p) => (
                      <div key={p.id} className="p-4 space-y-2">
                        <div className="flex justify-between items-start">
                          <div className="flex flex-col">
                            <p className="font-bold text-slate-900">{p.staffName}</p>
                            <p className="text-xs text-slate-500">
                              {new Date(p.date).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] bg-blue-50 text-blue-700 px-2 py-0.5 rounded font-bold">
                              {p.startTime} - {p.endTime}
                            </span>
                            {isHead && (
                              <button 
                                onClick={async () => {
                                  if (window.confirm('Supprimer ce planning ?')) {
                                    await deleteDoc(doc(db, 'plannedShifts', p.id));
                                    await logAction(`Planning supprimé pour ${p.staffName} le ${p.date}`);
                                  }
                                }}
                                className="p-1 text-rose-600 hover:bg-rose-50 rounded transition-colors"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                        {p.replacementName && (
                          <div className="flex items-center gap-1 text-[10px] text-emerald-600 font-bold bg-emerald-50 px-2 py-1 rounded-lg w-fit">
                            <RefreshCw size={10} /> Remplacé par: {p.replacementName}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <AnimatePresence>
          {showAddPlanning && (
            <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
              >
                <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-blue-600 text-white">
                  <h3 className="text-xl font-bold">Établir un Planning</h3>
                  <button onClick={() => setShowAddPlanning(false)} className="text-white/80 hover:text-white">
                    <LogOut className="w-6 h-6" />
                  </button>
                </div>
                <form className="p-6 space-y-4" onSubmit={async (e) => {
                  e.preventDefault();
                  const formData = new FormData(e.currentTarget);
                  const staffUid = formData.get('staffUid') as string;
                  const staff = allStaff.find(s => s.uid === staffUid);
                  const replacementUid = formData.get('replacementUid') as string;
                  const replacement = allStaff.find(s => s.uid === replacementUid);

                  const newPlanning: Omit<PlannedShift, 'id'> = {
                    uid: staffUid,
                    staffName: staff?.name || 'Inconnu',
                    service: staff?.service || 'Inconnu',
                    date: formData.get('date') as string,
                    startTime: formData.get('startTime') as string,
                    endTime: formData.get('endTime') as string,
                    replacementUid: replacementUid || undefined,
                    replacementName: replacement?.name || undefined,
                  };

                  try {
                    await addDoc(collection(db, 'plannedShifts'), newPlanning);
                    await logAction(`Planning établi pour ${newPlanning.staffName} le ${newPlanning.date}`);
                    setShowAddPlanning(false);
                  } catch (error) {
                    handleFirestoreError(error, OperationType.CREATE, 'plannedShifts');
                  }
                }}>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-slate-700">Personnel</label>
                    <select name="staffUid" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500">
                      {allStaff.filter(s => {
                        if (staffProfile?.role === 'nurse_head') return s.role.includes('nurse');
                        if (staffProfile?.role === 'doctor_head') return s.role.includes('doctor');
                        return true;
                      }).map(s => <option key={s.uid} value={s.uid}>{s.name} ({s.role})</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-slate-700">Date</label>
                    <input name="date" type="date" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-slate-700">Début</label>
                      <input name="startTime" type="time" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-slate-700">Fin</label>
                      <input name="endTime" type="time" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-slate-700">Remplaçant (Optionnel)</label>
                    <select name="replacementUid" className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500">
                      <option value="">Aucun</option>
                      {allStaff.map(s => <option key={s.uid} value={s.uid}>{s.name}</option>)}
                    </select>
                  </div>
                  <div className="flex justify-end gap-3 pt-4">
                    <button type="button" onClick={() => setShowAddPlanning(false)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg">Annuler</button>
                    <button type="submit" className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">Enregistrer</button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  const NurseTreatmentView = () => {
    const activeTreatments = visits.filter(v => v.status === 'completed');
    
    const handleAdminister = async (visitId: string) => {
      await updateDoc(doc(db, 'visits', visitId), {
        isAdministered: true,
        administeredBy: user?.uid,
        administeredAt: new Date().toISOString()
      });
      await logAction(`Traitement administré pour la visite ${visitId}`);
    };

    return (
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <h2 className="text-2xl font-bold text-slate-900">Traitements et Prescriptions</h2>
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <div className="w-3 h-3 bg-emerald-500 rounded-full"></div>
            <span>Prêt pour administration</span>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {activeTreatments.map(visit => {
            const patient = patients.find(p => p.id === visit.patientId);
            if (!visit.prescription) return null;

            return (
              <motion.div 
                key={visit.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden flex flex-col"
              >
                <div className="p-4 bg-emerald-50 border-b border-emerald-100 flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <User size={18} className="text-emerald-600" />
                    <span className="font-bold text-emerald-900">{patient?.name || 'Patient Inconnu'}</span>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                    visit.isAdministered ? 'bg-blue-100 text-blue-700' : 'bg-emerald-200 text-emerald-800'
                  }`}>
                    {visit.isAdministered ? 'Administré' : 'À faire'}
                  </span>
                </div>
                <div className="p-4 space-y-4 flex-1">
                  {/* Diagnosis Context */}
                  <div className="p-3 bg-blue-50 rounded-xl border border-blue-100">
                    <p className="text-[10px] font-bold text-blue-600 uppercase mb-1">Diagnostic du Docteur</p>
                    <p className="text-sm text-slate-700 italic">"{visit.consultation?.diagnosis || 'Non spécifié'}"</p>
                  </div>

                  <div className="space-y-3">
                    <p className="text-[10px] font-bold text-slate-400 uppercase">Médicaments à administrer</p>
                    {visit.prescription.meds.map((med, idx) => (
                      <div key={idx} className="p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-2">
                        <div className="flex justify-between items-start">
                          <span className="font-bold text-slate-900">{med.name}</span>
                          <span className="text-xs font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-lg">{med.dosage}</span>
                        </div>
                        <div className="flex items-center gap-4 text-xs text-slate-600">
                          <div className="flex items-center gap-1">
                            <Clock size={12} />
                            <span>{med.frequency}</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <Activity size={12} />
                            <span>{med.route || 'Oral'}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="p-4 bg-slate-50 border-t border-slate-100 space-y-3">
                  <div className="flex justify-between items-center text-[10px] text-slate-400">
                    <span>ID: {visit.id.slice(0, 8)}</span>
                    <span>{new Date(visit.date).toLocaleDateString()}</span>
                  </div>
                  {!visit.isAdministered && (
                    <button 
                      onClick={() => handleAdminister(visit.id)}
                      className="w-full py-2.5 bg-emerald-600 text-white rounded-xl font-bold text-sm hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100 flex items-center justify-center gap-2"
                    >
                      <CheckCircle2 size={16} /> Marquer comme administré
                    </button>
                  )}
                  {visit.isAdministered && (
                    <div className="flex items-center justify-center gap-2 text-emerald-600 font-bold text-xs py-2">
                      <CheckCircle2 size={16} /> Administré le {new Date(visit.administeredAt || '').toLocaleString()}
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })}
          {activeTreatments.length === 0 && (
            <div className="col-span-full py-12 text-center bg-white rounded-2xl border border-dashed border-slate-200">
              <p className="text-slate-400">Aucun traitement actif à afficher.</p>
            </div>
          )}
        </div>
      </div>
    );
  };
  const VisitsView = () => {
    const [selectedVisit, setSelectedVisit] = useState<Visit | null>(null);

    const handleConsultation = async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!selectedVisit) return;
      const formData = new FormData(e.currentTarget);
      
      const labRequests = labTests
        .filter(t => formData.get(`test_${t.id}`) === 'on')
        .map(t => ({ testId: t.id, testName: t.name, status: 'pending' as const }));

      const nextStatus = labRequests.length > 0 ? 'lab_pending' : 'diagnosis_ready';
      
      // Complete current task
      if (selectedVisit.currentTaskId) {
        await completeTask(selectedVisit.currentTaskId);
      }

      // Create next task
      let nextTaskId = '';
      if (labRequests.length > 0) {
        nextTaskId = await createServiceTask({
          type: 'lab',
          title: `Tests Labo: ${patients.find(p => p.id === selectedVisit.patientId)?.name}`,
          description: `Analyses demandées: ${labRequests.map(r => r.testName).join(', ')}`,
          patientId: selectedVisit.patientId,
          patientName: patients.find(p => p.id === selectedVisit.patientId)?.name,
          service: 'Laboratoire'
        });
      } else {
        nextTaskId = await createServiceTask({
          type: 'consultation',
          title: `Finaliser: ${patients.find(p => p.id === selectedVisit.patientId)?.name}`,
          description: `Prêt pour diagnostic final et ordonnance.`,
          patientId: selectedVisit.patientId,
          patientName: patients.find(p => p.id === selectedVisit.patientId)?.name,
          service: staffProfile?.service || 'Urgences',
          handledBy: user?.uid
        });
      }

      try {
        await updateDoc(doc(db, 'visits', selectedVisit.id), {
          status: nextStatus,
          consultation: {
            symptoms: formData.get('symptoms'),
            notes: formData.get('notes'),
            diagnosis: ''
          },
          labRequests: labRequests,
          doctorId: user?.uid,
          currentTaskId: nextTaskId
        });
        
        await logAction(`Consultation effectuée pour la visite ${selectedVisit.id}`);
        setSelectedVisit(null);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `visits/${selectedVisit.id}`);
      }
    };

    const handleFinalDiagnosis = async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!selectedVisit) return;
      const formData = new FormData(e.currentTarget);
      
      const meds = pharmacyStock
        .filter(item => formData.get(`med_${item.id}`) === 'on')
        .map(item => ({
          name: item.name,
          dosage: formData.get(`dosage_${item.id}`) as string,
          frequency: formData.get(`freq_${item.id}`) as string,
          available: item.available,
          price: item.price
        }));

      const total = meds.reduce((acc, m) => acc + m.price, 0);

      if (selectedVisit.currentTaskId) {
        await completeTask(selectedVisit.currentTaskId);
      }

      try {
        await updateDoc(doc(db, 'visits', selectedVisit.id), {
          status: 'completed',
          'consultation.diagnosis': formData.get('diagnosis'),
          prescription: { meds, total },
          currentTaskId: null
        });

        await logAction(`Diagnostic final et ordonnance pour la visite ${selectedVisit.id}`);
        setSelectedVisit(null);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `visits/${selectedVisit.id}`);
      }
    };

    return (
      <div className="space-y-6">
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100">
                  <th className="p-4 text-sm font-semibold text-slate-600">Patient</th>
                  <th className="p-4 text-sm font-semibold text-slate-600">Date</th>
                  <th className="p-4 text-sm font-semibold text-slate-600">Vitals</th>
                  <th className="p-4 text-sm font-semibold text-slate-600">Statut</th>
                  <th className="p-4 text-sm font-semibold text-slate-600">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {visits.map((visit) => {
                  const patient = patients.find(p => p.id === visit.patientId);
                  return (
                    <tr key={visit.id} className="hover:bg-slate-50 transition-colors">
                      <td className="p-4">
                        <p className="font-medium text-slate-900">{patient?.name}</p>
                        <p className="text-xs text-slate-500 font-mono">{patient?.id}</p>
                      </td>
                      <td className="p-4 text-sm text-slate-600">{new Date(visit.date).toLocaleString()}</td>
                      <td className="p-4">
                        {visit.vitals && (
                          <div className="text-[10px] flex flex-wrap gap-1">
                            <span className="bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded font-bold uppercase">T: {visit.vitals.temp}°C</span>
                            <span className="bg-emerald-50 text-emerald-600 px-1.5 py-0.5 rounded font-bold uppercase">TA: {visit.vitals.bp}</span>
                          </div>
                        )}
                      </td>
                      <td className="p-4">
                        <span className={`px-2 py-1 rounded-lg text-[10px] font-bold uppercase ${
                          visit.status === 'completed' ? 'bg-emerald-100 text-emerald-700' :
                          visit.status === 'waiting' ? 'bg-amber-100 text-amber-700' :
                          'bg-blue-100 text-blue-700'
                        }`}>
                          {visit.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="p-4">
                        <div className="flex items-center gap-2">
                          {(staffProfile?.role === 'doctor' || staffProfile?.role === 'doctor_head') && visit.status === 'waiting' && (
                            <button onClick={() => setSelectedVisit(visit)} className="text-blue-600 hover:text-blue-800 font-bold text-sm flex items-center gap-1">
                              Consulter <ChevronRight className="w-4 h-4" />
                            </button>
                          )}
                          {(staffProfile?.role === 'doctor' || staffProfile?.role === 'doctor_head') && (visit.status === 'lab_completed' || visit.status === 'diagnosis_ready') && (
                            <button onClick={() => setSelectedVisit(visit)} className="text-emerald-600 hover:text-emerald-800 font-bold text-sm flex items-center gap-1">
                              Finaliser <ChevronRight className="w-4 h-4" />
                            </button>
                          )}
                          {visit.status === 'completed' && (
                            <button onClick={() => setSelectedVisit(visit)} className="text-slate-600 hover:text-slate-800 font-bold text-sm flex items-center gap-1">
                              <Printer className="w-4 h-4" /> Ordonnance
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden divide-y divide-slate-100">
            {visits.map((visit) => {
              const patient = patients.find(p => p.id === visit.patientId);
              return (
                <div key={visit.id} className="p-4 space-y-3">
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="font-bold text-slate-900">{patient?.name}</p>
                      <p className="text-xs text-slate-500 font-mono">{patient?.id}</p>
                    </div>
                    <span className={`px-2 py-1 rounded-lg text-[10px] font-bold uppercase ${
                      visit.status === 'completed' ? 'bg-emerald-100 text-emerald-700' :
                      visit.status === 'waiting' ? 'bg-amber-100 text-amber-700' :
                      'bg-blue-100 text-blue-700'
                    }`}>
                      {visit.status.replace('_', ' ')}
                    </span>
                  </div>
                  {visit.vitals && (
                    <div className="flex flex-wrap gap-2">
                      <span className="text-[10px] bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded font-bold uppercase">T: {visit.vitals.temp}°C</span>
                      <span className="text-[10px] bg-emerald-50 text-emerald-600 px-1.5 py-0.5 rounded font-bold uppercase">TA: {visit.vitals.bp}</span>
                    </div>
                  )}
                  <p className="text-xs text-slate-400">{new Date(visit.date).toLocaleString()}</p>
                  
                  <div className="flex flex-col gap-2">
                    {(staffProfile?.role === 'doctor' || staffProfile?.role === 'doctor_head') && visit.status === 'waiting' && (
                      <button 
                        onClick={() => setSelectedVisit(visit)}
                        className="w-full py-2 bg-blue-50 text-blue-600 rounded-lg font-bold text-sm flex items-center justify-center gap-2"
                      >
                        Consulter <Plus className="w-4 h-4" />
                      </button>
                    )}
                    {(staffProfile?.role === 'doctor' || staffProfile?.role === 'doctor_head') && (visit.status === 'lab_completed' || visit.status === 'diagnosis_ready') && (
                      <button 
                        onClick={() => setSelectedVisit(visit)}
                        className="w-full py-2 bg-emerald-50 text-emerald-600 rounded-lg font-bold text-sm flex items-center justify-center gap-2"
                      >
                        Finaliser <Plus className="w-4 h-4" />
                      </button>
                    )}
                    {visit.status === 'completed' && (
                      <button 
                        onClick={() => setSelectedVisit(visit)}
                        className="w-full py-2 bg-slate-50 text-slate-600 rounded-lg font-bold text-sm flex items-center justify-center gap-2"
                      >
                        <Printer className="w-4 h-4" /> Ordonnance
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Consultation Modal */}
        <AnimatePresence>
          {selectedVisit && selectedVisit.status === 'waiting' && (
            <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden max-h-[90vh] flex flex-col"
              >
                <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                  <h3 className="text-xl font-bold text-slate-900">Consultation Médicale</h3>
                  <button onClick={() => setSelectedVisit(null)} className="text-slate-400 hover:text-slate-600">
                    <LogOut className="w-6 h-6" />
                  </button>
                </div>
                <form className="p-6 overflow-y-auto space-y-6" onSubmit={handleConsultation}>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-4">
                      <div className="bg-slate-50 p-4 rounded-xl space-y-2">
                        <h4 className="text-sm font-bold text-slate-700 uppercase tracking-wider">Signes Vitaux</h4>
                        <div className="grid grid-cols-2 gap-2 text-sm">
                          <p><span className="text-slate-500">Temp:</span> {selectedVisit.vitals?.temp}°C</p>
                          <p><span className="text-slate-500">TA:</span> {selectedVisit.vitals?.bp}</p>
                          <p><span className="text-slate-500">Pouls:</span> {selectedVisit.vitals?.pulse} bpm</p>
                          <p><span className="text-slate-500">Poids:</span> {selectedVisit.vitals?.weight} kg</p>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Symptômes & Motif</label>
                        <textarea name="symptoms" required className="w-full p-3 border border-slate-200 rounded-lg h-24 outline-none focus:ring-2 focus:ring-blue-500" />
                      </div>
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Notes Cliniques</label>
                        <textarea name="notes" className="w-full p-3 border border-slate-200 rounded-lg h-24 outline-none focus:ring-2 focus:ring-blue-500" />
                      </div>
                    </div>
                    <div className="space-y-4">
                      <h4 className="text-sm font-bold text-slate-700 uppercase tracking-wider">Examens de Laboratoire</h4>
                      <div className="space-y-2 max-h-64 overflow-y-auto p-2 border border-slate-100 rounded-xl">
                        {labTests.map(test => (
                          <label key={test.id} className="flex items-center gap-3 p-2 hover:bg-slate-50 rounded-lg cursor-pointer">
                            <input type="checkbox" name={`test_${test.id}`} className="w-4 h-4 text-blue-600 rounded" />
                            <span className="text-sm text-slate-700">{test.name}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                    <button type="button" onClick={() => setSelectedVisit(null)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg">Annuler</button>
                    <button type="submit" className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">Envoyer au Labo / Suivant</button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Final Diagnosis & Prescription Modal */}
        <AnimatePresence>
          {selectedVisit && (selectedVisit.status === 'lab_completed' || selectedVisit.status === 'diagnosis_ready') && (
            <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden max-h-[90vh] flex flex-col"
              >
                <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                  <h3 className="text-xl font-bold text-slate-900">Diagnostic Final & Ordonnance</h3>
                  <button onClick={() => setSelectedVisit(null)} className="text-slate-400 hover:text-slate-600">
                    <LogOut className="w-6 h-6" />
                  </button>
                </div>
                <form className="p-6 overflow-y-auto space-y-6" onSubmit={handleFinalDiagnosis}>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-4">
                      <div className="bg-blue-50 p-4 rounded-xl space-y-3">
                        <h4 className="text-sm font-bold text-blue-700 uppercase tracking-wider">Résultats Labo</h4>
                        {selectedVisit.labRequests?.map((req, i) => (
                          <div key={i} className="text-sm bg-white p-2 rounded-lg border border-blue-100">
                            <p className="font-semibold text-slate-700">{req.testName}</p>
                            <p className="text-blue-600">{req.result || 'Pas de résultat'}</p>
                          </div>
                        ))}
                      </div>
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Diagnostic Final</label>
                        <textarea name="diagnosis" required className="w-full p-3 border border-slate-200 rounded-lg h-32 outline-none focus:ring-2 focus:ring-blue-500" />
                      </div>
                    </div>
                    <div className="space-y-4">
                      <h4 className="text-sm font-bold text-slate-700 uppercase tracking-wider">Prescription Médicale</h4>
                      <div className="space-y-3 max-h-96 overflow-y-auto p-2 border border-slate-100 rounded-xl">
                        {pharmacyStock.map(item => (
                          <div key={item.id} className="p-3 border border-slate-50 rounded-xl space-y-2 bg-slate-50/50">
                            <label className="flex items-center justify-between cursor-pointer">
                              <div className="flex items-center gap-3">
                                <input type="checkbox" name={`med_${item.id}`} className="w-4 h-4 text-blue-600 rounded" />
                                <span className="text-sm font-medium text-slate-900">{item.name}</span>
                              </div>
                              <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${item.available ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                                {item.available ? 'Disponible' : 'Rupture'} - {item.price} FCFA
                              </span>
                            </label>
                            <div className="grid grid-cols-2 gap-2">
                              <input name={`dosage_${item.id}`} placeholder="Posologie (ex: 1cp)" className="text-xs p-1.5 border border-slate-200 rounded outline-none" />
                              <input name={`freq_${item.id}`} placeholder="Fréquence (ex: 3x/j)" className="text-xs p-1.5 border border-slate-200 rounded outline-none" />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                    <button type="button" onClick={() => setSelectedVisit(null)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg">Annuler</button>
                    <button type="submit" className="px-6 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700">Finaliser & Imprimer</button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Prescription View Modal */}
        <AnimatePresence>
          {selectedVisit && selectedVisit.status === 'completed' && (
            <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden"
              >
                <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                  <div className="flex items-center gap-2">
                    <Activity className="w-6 h-6 text-blue-600" />
                    <h3 className="text-xl font-bold text-slate-900">Ordonnance Médicale</h3>
                  </div>
                  <button onClick={() => setSelectedVisit(null)} className="text-slate-400 hover:text-slate-600">
                    <LogOut className="w-6 h-6" />
                  </button>
                </div>
                <div className="p-8 space-y-8" id="printable-prescription">
                  <div className="flex justify-between items-start border-b border-slate-100 pb-6">
                    <div>
                      <h2 className="text-2xl font-bold text-slate-900">MediFlow Hospital</h2>
                      <p className="text-sm text-slate-500">Service de Consultation Générale</p>
                      <p className="text-sm text-slate-500">Tél: +237 600 000 000</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold text-slate-900">Date: {new Date(selectedVisit.date).toLocaleDateString()}</p>
                      <p className="text-sm text-slate-500">ID: {selectedVisit.id}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-8">
                    <div>
                      <h4 className="text-xs font-bold text-slate-400 uppercase mb-2">Patient</h4>
                      <p className="font-bold text-slate-900">{patients.find(p => p.id === selectedVisit.patientId)?.name}</p>
                      <p className="text-sm text-slate-600">Âge: {calculateAge(patients.find(p => p.id === selectedVisit.patientId)?.dob || '')} ans</p>
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-400 uppercase mb-2">Médecin</h4>
                      <p className="font-bold text-slate-900">Dr. {staffProfile?.name}</p>
                      <p className="text-sm text-slate-600">Matricule: {staffProfile?.uid.substr(0, 8)}</p>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <h4 className="text-xs font-bold text-slate-400 uppercase border-b border-slate-100 pb-2">Médicaments Prescrits</h4>
                    <table className="w-full">
                      <thead>
                        <tr className="text-left text-xs font-bold text-slate-500">
                          <th className="pb-2">Désignation</th>
                          <th className="pb-2">Posologie</th>
                          <th className="pb-2 text-right">Prix (Est.)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {selectedVisit.prescription?.meds.map((med, i) => (
                          <tr key={i} className="text-sm">
                            <td className="py-3">
                              <p className="font-bold text-slate-800">{med.name}</p>
                              <p className="text-xs text-slate-500">{med.frequency}</p>
                            </td>
                            <td className="py-3 text-slate-600">{med.dosage}</td>
                            <td className="py-3 text-right font-mono text-slate-900">{med.price} FCFA</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-slate-100">
                          <td colSpan={2} className="pt-4 font-bold text-slate-900">Total Estimation Pharmacie</td>
                          <td className="pt-4 text-right font-bold text-blue-600 text-lg">{selectedVisit.prescription?.total} FCFA</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  <div className="pt-12 flex justify-between items-end">
                    <div className="text-[10px] text-slate-400 max-w-xs">
                      Cette ordonnance est générée électroniquement. Veuillez vérifier la disponibilité des médicaments à la pharmacie centrale.
                    </div>
                    <div className="text-center border-t border-slate-200 pt-2 px-8">
                      <p className="text-xs font-bold text-slate-900">Cachet & Signature</p>
                    </div>
                  </div>
                </div>
                <div className="p-6 bg-slate-50 flex justify-end gap-3">
                  <button onClick={() => setSelectedVisit(null)} className="px-4 py-2 text-slate-600 hover:bg-slate-200 rounded-lg">Fermer</button>
                  <button onClick={() => window.print()} className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 flex items-center gap-2 shadow-lg shadow-blue-100">
                    <Printer className="w-5 h-5" /> Imprimer l'Ordonnance
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  const LabView = () => {
    const pendingVisits = visits.filter(v => v.status === 'lab_pending');
    const [selectedLabVisit, setSelectedLabVisit] = useState<Visit | null>(null);

    const handleLabResults = async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!selectedLabVisit) return;
      const formData = new FormData(e.currentTarget);
      
      const updatedRequests = selectedLabVisit.labRequests?.map(req => ({
        ...req,
        status: 'completed' as const,
        result: formData.get(`result_${req.testId}`) as string
      }));

      if (selectedLabVisit.currentTaskId) {
        await completeTask(selectedLabVisit.currentTaskId);
      }

      const taskId = await createServiceTask({
        type: 'consultation',
        title: `Résultats Labo: ${patients.find(p => p.id === selectedLabVisit.patientId)?.name}`,
        description: `Les résultats d'analyses sont disponibles.`,
        patientId: selectedLabVisit.patientId,
        patientName: patients.find(p => p.id === selectedLabVisit.patientId)?.name,
        service: allStaff.find(s => s.uid === selectedLabVisit.doctorId)?.service || 'Urgences',
        handledBy: selectedLabVisit.doctorId
      });

      try {
        await updateDoc(doc(db, 'visits', selectedLabVisit.id), {
          status: 'lab_completed',
          labRequests: updatedRequests,
          currentTaskId: taskId
        });

        await logAction(`Résultats labo saisis pour la visite ${selectedLabVisit.id}`);
        setSelectedLabVisit(null);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `visits/${selectedLabVisit.id}`);
      }
    };

    return (
      <div className="space-y-6">
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center gap-2">
            <Clock className="w-5 h-5 text-amber-500" />
            <h3 className="font-bold text-slate-900">Analyses en Attente</h3>
          </div>
          <div className="divide-y divide-slate-50">
            {pendingVisits.length === 0 ? (
              <div className="p-12 text-center text-slate-400">Aucune analyse en attente.</div>
            ) : (
              pendingVisits.map(visit => (
                <div key={visit.id} className="p-4 flex items-center justify-between hover:bg-slate-50 transition-colors">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-purple-100 rounded-full flex items-center justify-center">
                      <FlaskConical className="w-5 h-5 text-purple-600" />
                    </div>
                    <div>
                      <p className="font-medium text-slate-900">{patients.find(p => p.id === visit.patientId)?.name}</p>
                      <p className="text-xs text-slate-500">{visit.labRequests?.length} examen(s) demandé(s)</p>
                    </div>
                  </div>
                  <button 
                    onClick={() => setSelectedLabVisit(visit)}
                    className="bg-purple-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-purple-700"
                  >
                    Saisir Résultats
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <AnimatePresence>
          {selectedLabVisit && (
            <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden"
              >
                <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                  <h3 className="text-xl font-bold text-slate-900">Saisie des Résultats</h3>
                  <button onClick={() => setSelectedLabVisit(null)} className="text-slate-400 hover:text-slate-600">
                    <LogOut className="w-6 h-6" />
                  </button>
                </div>
                <form className="p-6 space-y-4" onSubmit={handleLabResults}>
                  <div className="space-y-4">
                    {selectedLabVisit.labRequests?.map((req, i) => (
                      <div key={i} className="space-y-1">
                        <label className="text-sm font-bold text-slate-700">{req.testName}</label>
                        <textarea 
                          name={`result_${req.testId}`} 
                          required 
                          placeholder="Saisir le résultat de l'analyse..."
                          className="w-full p-2 border border-slate-200 rounded-lg h-20 outline-none focus:ring-2 focus:ring-purple-500" 
                        />
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-end gap-3 pt-4">
                    <button type="button" onClick={() => setSelectedLabVisit(null)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg">Annuler</button>
                    <button type="submit" className="px-6 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700">Valider & Envoyer au Docteur</button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  const PharmacyView = () => {
    return (
      <div className="space-y-6">
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex justify-between items-center">
            <h3 className="font-bold text-slate-900">Inventaire Pharmacie</h3>
            <button className="text-sm bg-blue-50 text-blue-600 px-3 py-1 rounded-lg font-medium">Ajouter Stock</button>
          </div>
          
          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100">
                  <th className="p-4 text-sm font-semibold text-slate-600">Médicament</th>
                  <th className="p-4 text-sm font-semibold text-slate-600">Prix Unitaire</th>
                  <th className="p-4 text-sm font-semibold text-slate-600">Statut</th>
                  <th className="p-4 text-sm font-semibold text-slate-600">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {pharmacyStock.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                    <td className="p-4 font-medium text-slate-900">{item.name}</td>
                    <td className="p-4 text-sm font-mono text-slate-600">{item.price} FCFA</td>
                    <td className="p-4">
                      <span className={`px-2 py-1 rounded-lg text-xs font-medium ${item.available ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                        {item.available ? 'En Stock' : 'Rupture'}
                      </span>
                    </td>
                    <td className="p-4">
                      <button 
                        onClick={async () => {
                          await updateDoc(doc(db, 'pharmacyStock', item.id), { available: !item.available });
                          await logAction(`Stock mis à jour pour ${item.name}`);
                        }}
                        className="text-blue-600 hover:underline text-sm"
                      >
                        Basculer Disponibilité
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden divide-y divide-slate-100">
            {pharmacyStock.map((item) => (
              <div key={item.id} className="p-4 space-y-3">
                <div className="flex justify-between items-start">
                  <p className="font-bold text-slate-900">{item.name}</p>
                  <span className={`px-2 py-1 rounded-lg text-[10px] font-bold uppercase ${item.available ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                    {item.available ? 'En Stock' : 'Rupture'}
                  </span>
                </div>
                <p className="text-sm font-mono text-slate-600">{item.price} FCFA</p>
                <button 
                  onClick={async () => {
                    await updateDoc(doc(db, 'pharmacyStock', item.id), { available: !item.available });
                    await logAction(`Stock mis à jour pour ${item.name}`);
                  }}
                  className="w-full py-2 bg-blue-50 text-blue-600 rounded-lg font-bold text-sm"
                >
                  Basculer Disponibilité
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const AdminView = () => {
    const services = ['Administration', 'Accueil', 'Urgences', 'Pédiatrie', 'Chirurgie', 'Radiologie', 'Laboratoire', 'Pharmacie', 'Sécurité'];

    return (
      <div className="space-y-6">
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
          <h3 className="text-lg font-bold text-slate-900 mb-4">Administration du Système</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-6 bg-blue-50 rounded-2xl border border-blue-100">
              <h4 className="font-bold text-blue-900 mb-2">Données Initiales</h4>
              <p className="text-sm text-blue-700 mb-4">Initialisez les tests de laboratoire et le stock de pharmacie par défaut.</p>
              <button 
                onClick={seedData}
                className="bg-blue-600 text-white px-6 py-2 rounded-xl font-bold hover:bg-blue-700 transition-all"
              >
                Générer les Données
              </button>
            </div>
            <div className="p-6 bg-slate-50 rounded-2xl border border-slate-200">
              <h4 className="font-bold text-slate-900 mb-2">Gestion du Personnel</h4>
              <p className="text-sm text-slate-600 mb-4">Modifiez les rôles, services et habilitations.</p>
              <div className="space-y-3 max-h-96 overflow-y-auto">
                {allStaff.map(staff => (
                  <div key={staff.uid} className="p-3 bg-white rounded-xl border border-slate-100 space-y-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-bold text-slate-900">{staff.name}</p>
                        <p className="text-xs text-slate-500">{staff.email}</p>
                      </div>
                      <span className="text-[10px] font-bold uppercase bg-slate-100 px-2 py-0.5 rounded-full text-slate-500">
                        {staff.role}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-400 uppercase">Rôle</label>
                        <select 
                          value={staff.role}
                          onChange={async (e) => {
                            await updateDoc(doc(db, 'users', staff.uid), { role: e.target.value });
                            await logAction(`Rôle de ${staff.name} modifié en ${e.target.value}`);
                          }}
                          className="w-full text-xs p-1.5 border border-slate-200 rounded-lg outline-none focus:ring-1 focus:ring-blue-500"
                        >
                          <option value="admin">Admin</option>
                          <option value="doctor">Docteur</option>
                          <option value="doctor_head">Médecin Chef</option>
                          <option value="nurse">Infirmier</option>
                          <option value="nurse_head">Infirmier Chef</option>
                          <option value="lab">Labo</option>
                          <option value="pharmacy">Pharmacie</option>
                          <option value="security">Sécurité</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-400 uppercase">Service</label>
                        <select 
                          value={staff.service || ''}
                          onChange={async (e) => {
                            await updateDoc(doc(db, 'users', staff.uid), { service: e.target.value });
                            await logAction(`Service de ${staff.name} modifié en ${e.target.value}`);
                          }}
                          className="w-full text-xs p-1.5 border border-slate-200 rounded-lg outline-none focus:ring-1 focus:ring-blue-500"
                        >
                          <option value="">Aucun</option>
                          {services.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // --- Seed Data ---

  const seedData = async () => {
    const labRef = collection(db, 'labTests');
    const labSnap = await getDocs(labRef);
    if (labSnap.empty) {
      const tests = [
        { id: 't1', name: 'NFS (Numération Formule Sanguine)', price: 5000 },
        { id: 't2', name: 'Paludisme (TDR/Goutte Epaisse)', price: 2500 },
        { id: 't3', name: 'Glycémie', price: 1500 },
        { id: 't4', name: 'Widal (Typhoïde)', price: 4000 },
        { id: 't5', name: 'VIH/SIDA', price: 0 },
        { id: 't6', name: 'Urine (ECBU)', price: 6000 },
      ];
      for (const t of tests) await setDoc(doc(db, 'labTests', t.id), t);
    }

    const pharmRef = collection(db, 'pharmacyStock');
    const pharmSnap = await getDocs(pharmRef);
    if (pharmSnap.empty) {
      const meds = [
        { id: 'm1', name: 'Paracétamol 500mg', price: 500, available: true },
        { id: 'm2', name: 'Amoxicilline 500mg', price: 1500, available: true },
        { id: 'm3', name: 'Artéméther/Luméfantrine', price: 2500, available: true },
        { id: 'm4', name: 'Ibuprofène 400mg', price: 800, available: true },
        { id: 'm5', name: 'Sérum Salé 500ml', price: 1200, available: true },
        { id: 'm6', name: 'Bétadine 125ml', price: 3500, available: false },
      ];
      for (const m of meds) await setDoc(doc(db, 'pharmacyStock', m.id), m);
    }
  };

  useEffect(() => {
    if (staffProfile?.role === 'admin') {
      seedData();
    }
  }, [staffProfile]);

  const ReportsView = () => {
    const [selectedStaff, setSelectedStaff] = useState<string>('');
    const [reportType, setReportType] = useState<'error' | 'commendation' | 'note'>('error');
    const [description, setDescription] = useState('');

    const handleSubmitReport = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!selectedStaff || !description) return;

      const staff = allStaff.find(s => s.uid === selectedStaff);
      const newReport: StaffReport = {
        id: doc(collection(db, 'staffReports')).id,
        staffUid: selectedStaff,
        staffName: staff?.name || 'Inconnu',
        reporterUid: user?.uid || '',
        reporterName: staffProfile?.name || 'Inconnu',
        date: new Date().toISOString(),
        type: reportType,
        description
      };

      await setDoc(doc(db, 'staffReports', newReport.id), newReport);
      await logAction(`Rapport de service établi pour ${staff?.name}`);
      setDescription('');
      setSelectedStaff('');
      alert('Rapport enregistré avec succès.');
    };

    const targetStaff = allStaff.filter(s => {
      if (staffProfile?.role === 'nurse_head') return s.role === 'nurse';
      if (staffProfile?.role === 'doctor_head') return s.role === 'doctor';
      if (staffProfile?.role === 'admin') return true;
      return false;
    });

    return (
      <div className="space-y-6">
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
          <h3 className="text-lg font-bold text-slate-900 mb-4">Établir un Rapport de Service</h3>
          <form onSubmit={handleSubmitReport} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-sm font-medium text-slate-700">Membre du Personnel</label>
                <select 
                  value={selectedStaff} 
                  onChange={(e) => setSelectedStaff(e.target.value)}
                  className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Sélectionner...</option>
                  {targetStaff.map(s => (
                    <option key={s.uid} value={s.uid}>{s.name} ({s.role})</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium text-slate-700">Type de Rapport</label>
                <select 
                  value={reportType} 
                  onChange={(e) => setReportType(e.target.value as any)}
                  className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="error">Erreur de Service</option>
                  <option value="commendation">Félicitations</option>
                  <option value="note">Note d'Information</option>
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium text-slate-700">Description des faits</label>
              <textarea 
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full p-3 border border-slate-200 rounded-lg h-32 outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="Détaillez l'erreur ou la note de service..."
              />
            </div>
            <button type="submit" className="bg-blue-600 text-white px-6 py-2 rounded-lg font-bold hover:bg-blue-700 transition-colors">
              Enregistrer le Rapport
            </button>
          </form>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
          <div className="p-4 border-b border-slate-100">
            <h3 className="font-bold text-slate-900">Historique des Rapports</h3>
          </div>
          <div className="divide-y divide-slate-50">
            {staffReports.filter(r => r.reporterUid === user?.uid).map(report => (
              <div key={report.id} className="p-4 flex items-center justify-between">
                <div>
                  <p className="font-bold text-slate-900">{report.staffName}</p>
                  <p className="text-sm text-slate-600">{report.description}</p>
                  <p className="text-xs text-slate-400">{new Date(report.date).toLocaleString()}</p>
                </div>
                <span className={`px-2 py-1 rounded-lg text-[10px] font-bold uppercase ${
                  report.type === 'error' ? 'bg-rose-100 text-rose-700' : 'bg-blue-100 text-blue-700'
                }`}>
                  {report.type}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const SecurityView = () => {
    const [incidentType, setIncidentType] = useState('Accès non autorisé');
    const [description, setDescription] = useState('');

    const handleReportIncident = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!description) return;

      await createServiceTask({
        type: 'security_check',
        title: `Incident: ${incidentType}`,
        description: description,
        service: 'Sécurité'
      });

      await logAction(`Incident de sécurité signalé: ${incidentType}`);
      setDescription('');
      alert('Incident signalé aux services compétents.');
    };

    return (
      <div className="space-y-6">
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
          <h3 className="text-lg font-bold text-slate-900 mb-4">Rapport d'Incident de Sécurité</h3>
          <form onSubmit={handleReportIncident} className="space-y-4">
            <div className="space-y-1">
              <label className="text-sm font-medium text-slate-700">Type d'Incident</label>
              <select 
                value={incidentType} 
                onChange={(e) => setIncidentType(e.target.value)}
                className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option>Accès non autorisé</option>
                <option>Comportement suspect</option>
                <option>Vol / Perte</option>
                <option>Urgence sécuritaire</option>
                <option>Autre</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium text-slate-700">Description détaillée</label>
              <textarea 
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full p-3 border border-slate-200 rounded-lg h-32 outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="Décrivez l'incident..."
              />
            </div>
            <button type="submit" className="bg-rose-600 text-white px-6 py-2 rounded-lg font-bold hover:bg-rose-700 transition-colors">
              Signaler l'Incident
            </button>
          </form>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
          <div className="p-4 border-b border-slate-100">
            <h3 className="font-bold text-slate-900">Journal de Sécurité (Aujourd'hui)</h3>
          </div>
          <div className="divide-y divide-slate-50">
            {serviceTasks.filter(t => t.type === 'security_check').slice(0, 5).map(task => (
              <div key={task.id} className="p-4 flex items-center justify-between">
                <div>
                  <p className="font-bold text-slate-900">{task.title}</p>
                  <p className="text-sm text-slate-500">{task.description}</p>
                  <p className="text-xs text-slate-400">{new Date(task.createdAt).toLocaleString()}</p>
                </div>
                <span className={`px-2 py-1 rounded-lg text-xs font-bold uppercase ${
                  task.status === 'completed' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                }`}>
                  {task.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  // --- Main Render ---

  if (loading) return <LoadingScreen />;
  if (!user) return <LoginScreen onLogin={handleLogin} />;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row relative">
      {/* Mobile Header */}
      <div className="md:hidden bg-white border-b border-slate-200 p-4 flex items-center justify-between sticky top-0 z-40">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center text-white">
            <Activity className="w-5 h-5" />
          </div>
          <h1 className="font-bold text-slate-900 text-sm">Hôpital Providence</h1>
        </div>
        <button 
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
        >
          {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>

      {/* Sidebar Overlay */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-black/20 backdrop-blur-sm z-40 md:hidden"
          />
        )}
      </AnimatePresence>

      {/* Sidebar */}
      <aside className={`
        fixed inset-y-0 left-0 z-50 w-72 bg-white border-r border-slate-200 flex flex-col shrink-0 transition-transform duration-300 ease-in-out
        md:relative md:translate-x-0 md:w-64
        ${mobileMenuOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'}
      `}>
        <div className="p-6 border-b border-slate-100 flex items-center gap-3">
          <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center text-white">
            <Activity className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-bold text-slate-900 leading-tight">Hôpital Providence</h1>
            <p className="text-[10px] text-slate-400 uppercase tracking-widest">Système de Gestion</p>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          <button 
            onClick={() => { setActiveTab('dashboard'); setMobileMenuOpen(false); }}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'dashboard' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
          >
            <LayoutDashboard className="w-5 h-5" /> Tableau de bord
          </button>

          <button 
            onClick={() => { setActiveTab('tasks'); setMobileMenuOpen(false); }}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'tasks' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
          >
            <Bell className="w-5 h-5" /> Tâches Service
          </button>
          
          {(staffProfile?.role === 'admin' || staffProfile?.role === 'nurse' || staffProfile?.role === 'nurse_head') && (
            <button 
              onClick={() => { setActiveTab('patients'); setMobileMenuOpen(false); }}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'patients' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <User className="w-5 h-5" /> Patients
            </button>
          )}

          {(staffProfile?.role === 'admin' || staffProfile?.role === 'doctor' || staffProfile?.role === 'doctor_head' || staffProfile?.role === 'nurse' || staffProfile?.role === 'nurse_head') && (
            <button 
              onClick={() => { setActiveTab('visits'); setMobileMenuOpen(false); }}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'visits' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <Stethoscope className="w-5 h-5" /> Consultations
            </button>
          )}

          {(staffProfile?.role === 'admin' || staffProfile?.role === 'doctor_head' || staffProfile?.role === 'nurse_head' || staffProfile?.role === 'doctor' || staffProfile?.role === 'nurse') && (
            <button 
              onClick={() => { setActiveTab('planning'); setMobileMenuOpen(false); }}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'planning' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <Calendar className="w-5 h-5" /> Planning
            </button>
          )}

          {(staffProfile?.role === 'admin' || staffProfile?.role === 'nurse' || staffProfile?.role === 'nurse_head') && (
            <button 
              onClick={() => { setActiveTab('treatments'); setMobileMenuOpen(false); }}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'treatments' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <Activity className="w-5 h-5" /> Traitements
            </button>
          )}

          {(staffProfile?.role === 'admin' || staffProfile?.role === 'lab') && (
            <button 
              onClick={() => { setActiveTab('lab'); setMobileMenuOpen(false); }}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'lab' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <FlaskConical className="w-5 h-5" /> Laboratoire
            </button>
          )}

          {(staffProfile?.role === 'admin' || staffProfile?.role === 'pharmacy') && (
            <button 
              onClick={() => { setActiveTab('pharmacy'); setMobileMenuOpen(false); }}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'pharmacy' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <Pill className="w-5 h-5" /> Pharmacie
            </button>
          )}

          {(staffProfile?.role === 'admin' || staffProfile?.role === 'doctor_head' || staffProfile?.role === 'nurse_head') && (
            <button 
              onClick={() => { setActiveTab('reports'); setMobileMenuOpen(false); }}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'reports' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <FileText className="w-5 h-5" /> Rapports & Erreurs
            </button>
          )}
          {(staffProfile?.role === 'admin' || staffProfile?.role === 'security') && (
            <button 
              onClick={() => { setActiveTab('security'); setMobileMenuOpen(false); }}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'security' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <ShieldCheck className="w-5 h-5" /> Sécurité
            </button>
          )}
          {(staffProfile?.role === 'admin') && (
            <button 
              onClick={() => { setActiveTab('admin'); setMobileMenuOpen(false); }}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'admin' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <ShieldCheck className="w-5 h-5" /> Administration
            </button>
          )}
        </nav>

        <div className="p-4 border-t border-slate-100">
          <div className="bg-slate-50 p-4 rounded-2xl space-y-3">
            <div className="flex items-center gap-3">
              <img src={user.photoURL || ''} className="w-10 h-10 rounded-full border-2 border-white shadow-sm" alt="Avatar" />
              <div className="overflow-hidden">
                <p className="text-sm font-bold text-slate-900 truncate">{user.displayName}</p>
                <RoleBadge role={staffProfile?.role || 'nurse'} />
              </div>
            </div>
            <button 
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
            >
              <LogOut className="w-4 h-4" /> Déconnexion
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-4 md:p-10 overflow-y-auto max-h-screen">
        <header className="mb-8 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">
              {activeTab === 'dashboard' && 'Tableau de bord'}
              {activeTab === 'tasks' && 'Tâches du Service'}
              {activeTab === 'security' && 'Service Sécurité'}
              {activeTab === 'patients' && 'Gestion des Patients'}
              {activeTab === 'visits' && 'Visites & Consultations'}
              {activeTab === 'planning' && 'Planning du Personnel'}
              {activeTab === 'treatments' && 'Traitements Infirmiers'}
              {activeTab === 'lab' && 'Service Laboratoire'}
              {activeTab === 'pharmacy' && 'Pharmacie & Stock'}
              {activeTab === 'reports' && 'Rapports & Erreurs'}
              {activeTab === 'admin' && 'Administration'}
            </h2>
            <p className="text-slate-500">Bienvenue, {user.displayName?.split(' ')[0]}. Voici le récapitulatif d'aujourd'hui.</p>
          </div>
          <div className="flex items-center gap-4 w-full md:w-auto">
            <div className="text-left md:text-right flex-1">
              <p className="text-sm font-bold text-slate-900">{new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
              <p className="text-xs text-slate-400">Dernière connexion: {new Date(staffProfile?.lastLogin || '').toLocaleTimeString()}</p>
            </div>
            <div className="w-10 h-10 bg-white rounded-xl shadow-sm border border-slate-100 flex items-center justify-center shrink-0">
              <Calendar className="w-5 h-5 text-slate-400" />
            </div>
          </div>
        </header>

        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            transition={{ duration: 0.2 }}
          >
            {activeTab === 'dashboard' && <DashboardView />}
            {activeTab === 'tasks' && <TasksView />}
            {activeTab === 'security' && <SecurityView />}
            {activeTab === 'patients' && <PatientsView />}
            {activeTab === 'visits' && <VisitsView />}
            {activeTab === 'planning' && <PlanningView />}
            {activeTab === 'treatments' && <NurseTreatmentView />}
            {activeTab === 'lab' && <LabView />}
            {activeTab === 'pharmacy' && <PharmacyView />}
            {activeTab === 'reports' && <ReportsView />}
            {activeTab === 'admin' && <AdminView />}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
