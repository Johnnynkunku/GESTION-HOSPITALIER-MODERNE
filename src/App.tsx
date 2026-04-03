/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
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
  addDoc, 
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
  UserPlus
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { auth, db } from './firebase';

// --- Types ---

type UserRole = 'admin' | 'doctor' | 'doctor_head' | 'nurse' | 'nurse_head' | 'lab' | 'pharmacy';

interface StaffProfile {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  lastLogin: string;
  isClockedIn?: boolean;
  currentShiftId?: string;
  actions: { timestamp: string; action: string }[];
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

interface Patient {
  id: string;
  name: string;
  dob: string;
  gender: 'male' | 'female' | 'other';
  address: string;
  phone: string;
  bloodType: string;
  allergies: string;
  chronicConditions: string;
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
  prescription?: {
    meds: {
      name: string;
      dosage: string;
      frequency: string;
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
      <p className="text-slate-600 font-medium animate-pulse">Initialisation de MediFlow Pro...</p>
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
      <h1 className="text-3xl font-bold text-slate-900 mb-2">MediFlow Pro</h1>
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
  const colors = {
    admin: 'bg-purple-100 text-purple-700 border-purple-200',
    doctor: 'bg-blue-100 text-blue-700 border-blue-200',
    nurse: 'bg-emerald-100 text-emerald-700 border-emerald-200',
    lab: 'bg-amber-100 text-amber-700 border-amber-200',
    pharmacy: 'bg-rose-100 text-rose-700 border-rose-200',
  };
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${colors[role]}`}>
      {role.toUpperCase()}
    </span>
  );
};

// --- Main Application ---

export default function App() {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [staffProfile, setStaffProfile] = useState<StaffProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'dashboard' | 'patients' | 'visits' | 'lab' | 'pharmacy' | 'reports' | 'admin'>('dashboard');
  
  // State for data
  const [patients, setPatients] = useState<Patient[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [labTests, setLabTests] = useState<LabTest[]>([]);
  const [pharmacyStock, setPharmacyStock] = useState<PharmacyItem[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [staffReports, setStaffReports] = useState<StaffReport[]>([]);
  const [allStaff, setAllStaff] = useState<StaffProfile[]>([]);
  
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
    });

    // For visits, we might want to filter by date or status for performance
    const unsubVisits = onSnapshot(query(collection(db, 'visits'), orderBy('date', 'desc')), (snap) => {
      setVisits(snap.docs.map(d => ({ ...d.data(), id: d.id } as Visit)));
    });

    const unsubLab = onSnapshot(collection(db, 'labTests'), (snap) => {
      setLabTests(snap.docs.map(d => d.data() as LabTest));
    });

    const unsubPharmacy = onSnapshot(collection(db, 'pharmacyStock'), (snap) => {
      setPharmacyStock(snap.docs.map(d => d.data() as PharmacyItem));
    });

    const unsubShifts = onSnapshot(query(collection(db, 'shifts'), where('uid', '==', user.uid)), (snap) => {
      setShifts(snap.docs.map(d => d.data() as Shift));
    });

    const unsubReports = onSnapshot(collection(db, 'staffReports'), (snap) => {
      setStaffReports(snap.docs.map(d => d.data() as StaffReport));
    });

    const unsubAllStaff = onSnapshot(collection(db, 'users'), (snap) => {
      setAllStaff(snap.docs.map(d => d.data() as StaffProfile));
    });

    return () => {
      unsubPatients();
      unsubVisits();
      unsubLab();
      unsubPharmacy();
      unsubShifts();
      unsubReports();
      unsubAllStaff();
    };
  }, [user, staffProfile?.role]);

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
    return 'PAT-' + Math.random().toString(36).substr(2, 9).toUpperCase();
  };

  // --- Views ---

  const DashboardView = () => {
    const today = new Date().toISOString().split('T')[0];
    
    const myVisitsToday = visits.filter(v => {
      const visitDate = new Date(v.date).toISOString().split('T')[0];
      return visitDate === today && (v.doctorId === user?.uid || v.nurseId === user?.uid);
    });

    const incomingVisits = visits.filter(v => 
      (v.status === 'vitals_recorded' || v.status === 'lab_completed') && !v.doctorId
    );

    const myMonthlyShifts = shifts.filter(s => {
      const shiftMonth = new Date(s.startTime).getMonth();
      const currentMonth = new Date().getMonth();
      return shiftMonth === currentMonth;
    });

    const totalMonthlyHours = myMonthlyShifts.reduce((acc, s) => acc + (s.totalHours || 0), 0);

    const stats = [
      { label: 'Patients Totaux', value: patients.length, icon: User, color: 'bg-blue-500' },
      { label: 'Mes Cas (Aujourd\'hui)', value: myVisitsToday.length, icon: History, color: 'bg-emerald-500' },
      { label: 'Heures (Ce Mois)', value: totalMonthlyHours.toFixed(1) + 'h', icon: Clock, color: 'bg-purple-500' },
      { label: 'Statut Service', value: staffProfile?.isClockedIn ? 'En Service' : 'Hors Service', icon: Activity, color: staffProfile?.isClockedIn ? 'bg-green-500' : 'bg-slate-400' },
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
            {/* Incoming Consultations for Doctors */}
            {(staffProfile?.role === 'doctor' || staffProfile?.role === 'doctor_head') && (
              <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
                <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-blue-50/50">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-5 h-5 text-blue-600" />
                    <h3 className="font-bold text-slate-900">Consultations Entrantes</h3>
                  </div>
                  <span className="bg-blue-600 text-white text-xs px-2 py-1 rounded-full font-bold">{incomingVisits.length}</span>
                </div>
                <div className="divide-y divide-slate-50">
                  {incomingVisits.length === 0 ? (
                    <div className="p-8 text-center text-slate-400">Aucun patient en attente de consultation.</div>
                  ) : (
                    incomingVisits.map((visit) => {
                      const patient = patients.find(p => p.id === visit.patientId);
                      return (
                        <div key={visit.id} className="p-4 flex items-center justify-between hover:bg-slate-50 transition-colors">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center">
                              <User className="w-5 h-5 text-blue-600" />
                            </div>
                            <div>
                              <p className="font-medium text-slate-900">{patient?.name}</p>
                              <p className="text-xs text-slate-500">Vitals: {visit.vitals?.temp}°C, {visit.vitals?.bp}</p>
                            </div>
                          </div>
                          <button 
                            onClick={() => {
                              setActiveTab('visits');
                              // In a real app, we'd trigger the consultation modal here
                            }}
                            className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700"
                          >
                            Prendre en charge
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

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

        {/* Add Patient Modal */}
        <AnimatePresence>
          {showAddPatient && (
            <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden"
              >
                <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                  <h3 className="text-xl font-bold text-slate-900">Enregistrer un Nouveau Patient</h3>
                  <button onClick={() => setShowAddPatient(false)} className="text-slate-400 hover:text-slate-600">
                    <LogOut className="w-6 h-6" />
                  </button>
                </div>
                <form className="p-6 space-y-4" onSubmit={async (e) => {
                  e.preventDefault();
                  const formData = new FormData(e.currentTarget);
                  const newPatient: Patient = {
                    id: generatePatientId(),
                    name: formData.get('name') as string,
                    dob: formData.get('dob') as string,
                    gender: formData.get('gender') as any,
                    address: formData.get('address') as string,
                    phone: formData.get('phone') as string,
                    bloodType: formData.get('bloodType') as string,
                    allergies: formData.get('allergies') as string,
                    chronicConditions: formData.get('chronicConditions') as string,
                  };
                  await setDoc(doc(db, 'patients', newPatient.id), newPatient);
                  await logAction(`Nouveau patient enregistré: ${newPatient.name} (${newPatient.id})`);
                  setShowAddPatient(false);
                }}>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-slate-700">Nom Complet</label>
                      <input name="name" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-slate-700">Date de Naissance</label>
                      <input name="dob" type="date" required className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-slate-700">Genre</label>
                      <select name="gender" className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500">
                        <option value="male">Masculin</option>
                        <option value="female">Féminin</option>
                        <option value="other">Autre</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-slate-700">Téléphone</label>
                      <input name="phone" className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-slate-700">Groupe Sanguin</label>
                      <input name="bloodType" className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-slate-700">Adresse</label>
                      <input name="address" className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500" />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-slate-700">Allergies</label>
                    <textarea name="allergies" className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 h-20" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-slate-700">Conditions Chroniques</label>
                    <textarea name="chronicConditions" className="w-full p-2 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 h-20" />
                  </div>
                  <div className="flex justify-end gap-3 pt-4">
                    <button type="button" onClick={() => setShowAddPatient(false)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg">Annuler</button>
                    <button type="submit" className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">Enregistrer</button>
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
                  const newVisit: any = {
                    patientId: selectedPatient.id,
                    date: new Date().toISOString(),
                    status: 'waiting',
                    nurseId: user?.uid,
                    vitals: {
                      temp: parseFloat(formData.get('temp') as string),
                      bp: formData.get('bp') as string,
                      pulse: parseInt(formData.get('pulse') as string),
                      weight: parseFloat(formData.get('weight') as string),
                    }
                  };
                  await addDoc(collection(db, 'visits'), newVisit);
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

  const VisitsView = () => {
    const [selectedVisit, setSelectedVisit] = useState<Visit | null>(null);

    const handleConsultation = async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!selectedVisit) return;
      const formData = new FormData(e.currentTarget);
      
      const labRequests = labTests
        .filter(t => formData.get(`test_${t.id}`) === 'on')
        .map(t => ({ testId: t.id, testName: t.name, status: 'pending' as const }));

      await updateDoc(doc(db, 'visits', selectedVisit.id), {
        status: labRequests.length > 0 ? 'lab_pending' : 'diagnosis_ready',
        consultation: {
          symptoms: formData.get('symptoms'),
          notes: formData.get('notes'),
          diagnosis: ''
        },
        labRequests: labRequests,
        doctorId: user?.uid
      });
      
      await logAction(`Consultation effectuée pour la visite ${selectedVisit.id}`);
      setSelectedVisit(null);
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

      await updateDoc(doc(db, 'visits', selectedVisit.id), {
        status: 'completed',
        'consultation.diagnosis': formData.get('diagnosis'),
        prescription: { meds, total }
      });

      await logAction(`Diagnostic final et ordonnance pour la visite ${selectedVisit.id}`);
      setSelectedVisit(null);
    };

    return (
      <div className="space-y-6">
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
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
                        <div className="text-xs space-y-1">
                          <p><span className="text-slate-400">T°:</span> {visit.vitals.temp}°C</p>
                          <p><span className="text-slate-400">TA:</span> {visit.vitals.bp}</p>
                        </div>
                      )}
                    </td>
                    <td className="p-4">
                      <span className={`px-2 py-1 rounded-lg text-xs font-medium ${
                        visit.status === 'completed' ? 'bg-emerald-100 text-emerald-700' :
                        visit.status === 'waiting' ? 'bg-amber-100 text-amber-700' :
                        'bg-blue-100 text-blue-700'
                      }`}>
                        {visit.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="p-4">
                      {staffProfile?.role === 'doctor' && visit.status === 'waiting' && (
                        <button onClick={() => setSelectedVisit(visit)} className="text-blue-600 hover:underline text-sm font-medium">Consulter</button>
                      )}
                      {staffProfile?.role === 'doctor' && visit.status === 'lab_completed' && (
                        <button onClick={() => setSelectedVisit(visit)} className="text-emerald-600 hover:underline text-sm font-medium">Finaliser</button>
                      )}
                      {visit.status === 'completed' && (
                        <button onClick={() => setSelectedVisit(visit)} className="text-slate-600 hover:underline text-sm font-medium flex items-center gap-1">
                          <Printer className="w-4 h-4" /> Ordonnance
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
          {selectedVisit && selectedVisit.status === 'lab_completed' && (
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

      await updateDoc(doc(db, 'visits', selectedLabVisit.id), {
        status: 'lab_completed',
        labRequests: updatedRequests
      });

      await logAction(`Résultats labo saisis pour la visite ${selectedLabVisit.id}`);
      setSelectedLabVisit(null);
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
      </div>
    );
  };

  const AdminView = () => {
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
              <p className="text-sm text-slate-600 mb-4">Modifiez les rôles et habilitations des membres du personnel.</p>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {allStaff.map(staff => (
                  <div key={staff.uid} className="flex items-center justify-between p-2 bg-white rounded-lg border border-slate-100">
                    <div>
                      <p className="text-sm font-bold text-slate-900">{staff.name}</p>
                      <p className="text-xs text-slate-500">{staff.role}</p>
                    </div>
                    <select 
                      value={staff.role}
                      onChange={async (e) => {
                        await updateDoc(doc(db, 'users', staff.uid), { role: e.target.value });
                        await logAction(`Rôle de ${staff.name} modifié en ${e.target.value}`);
                      }}
                      className="text-xs p-1 border border-slate-200 rounded"
                    >
                      <option value="admin">Admin</option>
                      <option value="doctor">Docteur</option>
                      <option value="doctor_head">Médecin Chef</option>
                      <option value="nurse">Infirmier</option>
                      <option value="nurse_head">Infirmier Chef</option>
                      <option value="lab">Labo</option>
                      <option value="pharmacy">Pharmacie</option>
                    </select>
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

  // --- Main Render ---

  if (loading) return <LoadingScreen />;
  if (!user) return <LoginScreen onLogin={handleLogin} />;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="w-full md:w-64 bg-white border-r border-slate-200 flex flex-col shrink-0">
        <div className="p-6 border-b border-slate-100 flex items-center gap-3">
          <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center text-white">
            <Activity className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-bold text-slate-900 leading-tight">MediFlow Pro</h1>
            <p className="text-[10px] text-slate-400 uppercase tracking-widest">Hospital System</p>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          <button 
            onClick={() => setActiveTab('dashboard')}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'dashboard' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
          >
            <History className="w-5 h-5" /> Tableau de bord
          </button>
          
          {(staffProfile?.role === 'admin' || staffProfile?.role === 'nurse' || staffProfile?.role === 'nurse_head') && (
            <button 
              onClick={() => setActiveTab('patients')}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'patients' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <User className="w-5 h-5" /> Patients
            </button>
          )}

          {(staffProfile?.role === 'admin' || staffProfile?.role === 'doctor' || staffProfile?.role === 'doctor_head' || staffProfile?.role === 'nurse' || staffProfile?.role === 'nurse_head') && (
            <button 
              onClick={() => setActiveTab('visits')}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'visits' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <Stethoscope className="w-5 h-5" /> Consultations
            </button>
          )}

          {(staffProfile?.role === 'admin' || staffProfile?.role === 'lab') && (
            <button 
              onClick={() => setActiveTab('lab')}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'lab' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <FlaskConical className="w-5 h-5" /> Laboratoire
            </button>
          )}

          {(staffProfile?.role === 'admin' || staffProfile?.role === 'pharmacy') && (
            <button 
              onClick={() => setActiveTab('pharmacy')}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'pharmacy' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <Pill className="w-5 h-5" /> Pharmacie
            </button>
          )}

          {(staffProfile?.role === 'admin' || staffProfile?.role === 'doctor_head' || staffProfile?.role === 'nurse_head') && (
            <button 
              onClick={() => setActiveTab('reports')}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'reports' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <FileText className="w-5 h-5" /> Rapports & Erreurs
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
      <main className="flex-1 p-6 md:p-10 overflow-y-auto max-h-screen">
        <header className="mb-8 flex justify-between items-center">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">
              {activeTab === 'dashboard' && 'Tableau de bord'}
              {activeTab === 'patients' && 'Gestion des Patients'}
              {activeTab === 'visits' && 'Visites & Consultations'}
              {activeTab === 'lab' && 'Service Laboratoire'}
              {activeTab === 'pharmacy' && 'Pharmacie & Stock'}
              {activeTab === 'reports' && 'Rapports & Erreurs'}
              {activeTab === 'admin' && 'Administration'}
            </h2>
            <p className="text-slate-500">Bienvenue, {user.displayName?.split(' ')[0]}. Voici le récapitulatif d'aujourd'hui.</p>
          </div>
          <div className="hidden md:flex items-center gap-4">
            <div className="text-right">
              <p className="text-sm font-bold text-slate-900">{new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
              <p className="text-xs text-slate-400">Dernière connexion: {new Date(staffProfile?.lastLogin || '').toLocaleTimeString()}</p>
            </div>
            <div className="w-10 h-10 bg-white rounded-xl shadow-sm border border-slate-100 flex items-center justify-center">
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
            {activeTab === 'patients' && <PatientsView />}
            {activeTab === 'visits' && <VisitsView />}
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
