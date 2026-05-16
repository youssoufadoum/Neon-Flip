/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { Engine, GameState } from './game/Engine';
import { SoundManager } from './game/SoundManager';
import { motion, AnimatePresence } from 'motion/react';
import { Trophy, Play, RotateCcw, Zap, ShoppingBag, ListOrdered, User, Settings, Volume2, VolumeX, CreditCard, CheckCircle2 } from 'lucide-react';
import { cn } from './lib/utils';
import { PayPalScriptProvider, PayPalButtons } from "@paypal/react-paypal-js";
import { 
  collection, 
  query, 
  orderBy, 
  limit, 
  onSnapshot, 
  setDoc,
  updateDoc,
  increment,
  doc, 
  serverTimestamp,
  getDoc,
  getDocs
} from 'firebase/firestore';
import { signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import { db, auth } from './firebase';

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  // We don't want to crash the whole app in a hyper-casual game, just log it.
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const soundRef = useRef<SoundManager | null>(null);
  
  const [gameState, setGameState] = useState<GameState>({
    score: 0,
    highScore: 0,
    multiplier: 1,
    isGameOver: false,
    isPlaying: false,
    distance: 0,
  });

  const [leaderboard, setLeaderboard] = useState<any[]>([]);
  const [view, setView] = useState<'menu' | 'playing' | 'gameover' | 'leaderboard' | 'shop' | 'countdown'>('menu');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [hasAdsRemoved, setHasAdsRemoved] = useState(() => localStorage.getItem('hasAdsRemoved') === 'true');
  const [countdown, setCountdown] = useState<number | null>(null);
  const [playerColor, setPlayerColor] = useState('#00ffff');
  const [playerShape, setPlayerShape] = useState<'square' | 'circle' | 'triangle' | 'star'>('square');
  const [isMuted, setIsMuted] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [totalPoints, setTotalPoints] = useState(0);
  const [ownedSkins, setOwnedSkins] = useState<string[]>(['CYAN']);
  const [isTopUpVisible, setIsTopUpVisible] = useState(false);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [playerName, setPlayerName] = useState(() => {
    return localStorage.getItem('playerName') || `PLAYER_${Math.floor(Math.random() * 9000) + 1000}`;
  });

  const SKINS = [
    { name: 'CYAN', color: '#00ffff', shape: 'square', cost: 0 },
    { name: 'NEON PINK', color: '#ff00ff', shape: 'square', cost: 50 },
    { name: 'ORBIT', color: '#00ff00', shape: 'circle', cost: 150 },
    { name: 'DELTA', color: '#ffcc00', shape: 'triangle', cost: 300 },
    { name: 'SUPERNOVA', color: '#7000ff', shape: 'star', cost: 750 },
    { name: 'RUBY ROUND', color: '#ff0044', shape: 'circle', cost: 500 },
    { name: 'EMERALD TRI', color: '#00ff88', shape: 'triangle', cost: 400 },
    { name: 'GOLD STAR', color: '#ffd700', shape: 'star', cost: 1000 },
  ];

  useEffect(() => {
    if (soundRef.current) {
      soundRef.current.setMuted(isMuted);
    }
  }, [isMuted]);

  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setPlayerSkin({ color: playerColor, shape: playerShape });
    }
  }, [playerColor, playerShape]);

  // Initialize Auth
  useEffect(() => {
    signInAnonymously(auth).catch(err => {
      if (err.code === 'auth/admin-restricted-operation') {
        setAuthError('Anonymous auth is disabled in Firebase console.');
      }
      handleFirestoreError(err, OperationType.WRITE, 'auth');
    });
    
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        // Load user's high score
        const scoreRef = doc(db, 'scores', user.uid);
        getDoc(scoreRef).then(snap => {
          if (snap.exists()) {
            const data = snap.data();
            setGameState(prev => ({ ...prev, highScore: data.score }));
          }
        }).catch(err => handleFirestoreError(err, OperationType.GET, `scores/${user.uid}`));

        // Load user profile (points and skins)
        const userRef = doc(db, 'users', user.uid);
        const unsubUser = onSnapshot(userRef, (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            setTotalPoints(data.points || 0);
            setOwnedSkins(data.ownedSkins || ['CYAN']);
          } else {
            // Initialize user profile
            setDoc(userRef, { points: 0, ownedSkins: ['CYAN'] })
              .catch(err => handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`));
          }
        }, (err) => handleFirestoreError(err, OperationType.GET, `users/${user.uid}`));

        return () => unsubUser();
      }
    });
    return unsubscribe;
  }, []);

  // Listen to Leaderboard
  useEffect(() => {
    const q = query(collection(db, 'scores'), orderBy('score', 'desc'), limit(5));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const scores = snapshot.docs.map(doc => doc.data());
      setLeaderboard(scores);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'scores');
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (canvasRef.current && !engineRef.current) {
      soundRef.current = new SoundManager();
      engineRef.current = new Engine(canvasRef.current, (state) => {
        setGameState(state);
      });
      
      const handleResize = () => engineRef.current?.resize();
      window.addEventListener('resize', handleResize);
      
      requestAnimationFrame((t) => engineRef.current?.loop(t));
      
      return () => {
        window.removeEventListener('resize', handleResize);
      };
    }
  }, []);

  useEffect(() => {
    if (gameState.isGameOver && view !== 'gameover') {
      setView('gameover');
      soundRef.current?.playExplosion();
      soundRef.current?.stopMusic();
      
      saveScore(gameState.score);
    }
  }, [gameState.isGameOver]);

  const saveScore = async (score: number) => {
    if (!auth.currentUser) return;
    
    const userId = auth.currentUser.uid;
    const scoreRef = doc(db, 'scores', userId);
    const userRef = doc(db, 'users', userId);
    
    try {
      // Update high score
      const snap = await getDoc(scoreRef);
      if (!snap.exists() || snap.data().score < score) {
        await setDoc(scoreRef, {
          userId,
          name: playerName,
          score: score,
          timestamp: serverTimestamp(),
        });
      }

      // Add points to user profile
      await updateDoc(userRef, {
        points: increment(score)
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `scores/users/${userId}`);
    }
  };

  const handlePurchase = async (skin: { name: string, color: string, shape: string, cost: number }) => {
    if (!auth.currentUser) return;
    if (ownedSkins.includes(skin.name)) {
      setPlayerColor(skin.color);
      setPlayerShape(skin.shape as any);
      return;
    }

    if (totalPoints >= skin.cost) {
      const userId = auth.currentUser.uid;
      const userRef = doc(db, 'users', userId);
      try {
        await updateDoc(userRef, {
          points: increment(-skin.cost),
          ownedSkins: [...ownedSkins, skin.name]
        });
        setPlayerColor(skin.color);
        setPlayerShape(skin.shape as any);
        soundRef.current?.playTap();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${userId}`);
      }
    } else {
      setIsTopUpVisible(true);
    }
  };

  const handleTopUp = async (amount: number) => {
    if (!auth.currentUser) return;
    
    const userId = auth.currentUser.uid;
    const userRef = doc(db, 'users', userId);
    try {
      await updateDoc(userRef, {
        points: increment(amount)
      });
      setIsTopUpVisible(false);
      soundRef.current?.playTap();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${userId}`);
    }
  };

  useEffect(() => {
    if (view === 'countdown' && countdown !== null) {
      if (countdown > 0) {
        const timer = setTimeout(() => {
          setCountdown(countdown - 1);
          // Play a slightly higher tick for countdown
          if (soundRef.current) {
            soundRef.current.playTap();
          }
        }, 1000);
        return () => clearTimeout(timer);
      } else {
        const timer = setTimeout(() => {
          setView('playing');
          setCountdown(null);
          engineRef.current?.start();
          soundRef.current?.startMusic(2.5); // Start with slow music
        }, 500);
        return () => clearTimeout(timer);
      }
    }
  }, [view, countdown]);

  const handleTap = () => {
    if (view === 'menu' || view === 'gameover') {
      engineRef.current?.reset();
      setCountdown(3);
      setView('countdown');
      soundRef.current?.playTap();
    } else if (view === 'playing') {
      engineRef.current?.tap();
      soundRef.current?.playTap();
    }
  };

  const paypalOptions = {
    clientId: import.meta.env.VITE_PAYPAL_CLIENT_ID || "test",
    currency: "USD",
    intent: "capture",
  };

  return (
    <PayPalScriptProvider options={paypalOptions}>
      <div 
        className="relative w-full h-screen bg-[#050505] overflow-hidden select-none font-sans"
        onPointerDown={handleTap}
      >
      {/* Background Ambience */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-cyan-500/10 blur-[120px] rounded-full" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-fuchsia-500/10 blur-[120px] rounded-full" />
      </div>

      {/* Canvas Layer */}
      <div className="absolute inset-0 z-0">
        <canvas ref={canvasRef} className="w-full h-full block" />
      </div>

      {/* HUD Layer */}
      <AnimatePresence>
        {gameState.isPlaying && !gameState.isGameOver && (
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="absolute top-12 left-0 right-0 z-10 flex flex-col items-center pointer-events-none"
          >
            <div className="text-6xl font-black text-white tracking-tighter drop-shadow-[0_0_15px_rgba(255,255,255,0.5)]">
              {gameState.score}
            </div>
            <div className="flex items-center gap-2 mt-2 px-3 py-1 bg-white/5 border border-white/10 rounded-full backdrop-blur-sm">
              <Zap className="w-3 h-3 text-yellow-400 fill-yellow-400" />
              <span className="text-[10px] font-bold text-white/50 uppercase tracking-[0.2em]">Multiplier x{gameState.multiplier}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* UI States */}
      <AnimatePresence mode="wait">
        {view === 'menu' && (
          <motion.div 
            key="menu"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/60 backdrop-blur-xl"
          >
            <motion.div 
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.2 }}
              className="flex flex-col items-center"
            >
              <h1 className="text-8xl font-black italic text-transparent bg-clip-text bg-gradient-to-br from-cyan-400 to-fuchsia-500 tracking-tighter leading-none mb-2 filter drop-shadow-[0_0_30px_rgba(34,211,238,0.5)]">
                NEON<br />FLIP
              </h1>
              <p className="text-cyan-400/60 font-medium tracking-[0.3em] uppercase text-xs mb-8">One tap. Zero gravity.</p>
              
              <div className="flex flex-col gap-4 w-64">
                <button 
                  className="group relative flex items-center justify-center gap-3 w-full py-5 bg-white text-black font-black uppercase tracking-widest rounded-2xl hover:bg-cyan-400 transition-all active:scale-95"
                >
                  <Play className="w-6 h-6 fill-black" />
                  Tap to Start
                </button>
                
                <div className="flex gap-4">
                  <button 
                    onClick={(e) => { e.stopPropagation(); setView('leaderboard'); }}
                    className="flex-1 flex items-center justify-center p-4 bg-white/10 text-white rounded-2xl hover:bg-white/20 transition-all active:scale-90"
                  >
                    <ListOrdered className="w-6 h-6" />
                  </button>
                  <button 
                    onClick={(e) => { e.stopPropagation(); setView('shop'); }}
                    className="flex-1 flex items-center justify-center p-4 bg-white/10 text-white rounded-2xl hover:bg-white/20 transition-all active:scale-90"
                  >
                    <ShoppingBag className="w-6 h-6" />
                  </button>
                  <button 
                    onClick={(e) => { e.stopPropagation(); setIsSettingsOpen(!isSettingsOpen); }}
                    className={cn(
                      "flex-1 flex items-center justify-center p-4 bg-white/10 text-white rounded-2xl transition-all active:scale-90",
                      isSettingsOpen ? "bg-cyan-400 text-black" : "hover:bg-white/20"
                    )}
                  >
                    <Settings className="w-6 h-6" />
                  </button>
                </div>
              </div>

              {/* Settings Dropdown Overlay */}
              <AnimatePresence>
                {isSettingsOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 10, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.95 }}
                    className="absolute top-[80%] left-1/2 -translate-x-1/2 w-64 bg-[#111] border border-white/10 rounded-3xl p-6 shadow-2xl z-50 backdrop-blur-xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex flex-col gap-6">
                      <section>
                        <h3 className="text-[8px] font-black text-white/30 tracking-[0.4em] uppercase mb-3">Profile</h3>
                        <div className="relative">
                          <User className="absolute left-3 top-1/2 -translate-y-1/2 w-3 h-3 text-white/20" />
                          <input 
                            type="text" 
                            value={playerName}
                            onChange={(e) => {
                              const newName = e.target.value.toUpperCase().slice(0, 10);
                              setPlayerName(newName);
                              localStorage.setItem('playerName', newName);
                            }}
                            className="w-full bg-white/5 border border-white/10 rounded-xl py-3 pl-9 pr-3 text-white text-[10px] font-black focus:outline-none focus:border-cyan-400/50"
                            placeholder="NAME"
                          />
                        </div>
                      </section>

                      <section>
                        <h3 className="text-[8px] font-black text-white/30 tracking-[0.4em] uppercase mb-3">Audio</h3>
                        <button 
                          onClick={() => setIsMuted(!isMuted)}
                          className="flex items-center justify-between w-full p-3 bg-white/5 border border-white/10 rounded-xl"
                        >
                          {isMuted ? <VolumeX className="w-4 h-4 text-red-500" /> : <Volume2 className="w-4 h-4 text-cyan-400" />}
                          <div className={cn(
                            "w-8 h-4 rounded-full relative",
                            isMuted ? "bg-white/10" : "bg-cyan-400"
                          )}>
                            <div className={cn(
                              "absolute top-0.5 w-3 h-3 bg-white rounded-full transition-all",
                              isMuted ? "left-0.5" : "left-4.5"
                            )} />
                          </div>
                        </button>
                      </section>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          </motion.div>
        )}

        {view === 'gameover' && (
          <motion.div 
            key="gameover"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-red-500/10 backdrop-blur-3xl"
          >
            <motion.div 
              initial={{ y: 50, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              className="flex flex-col items-center text-center"
            >
              <div className="text-fuchsia-500 text-xs font-bold uppercase tracking-[0.5em] mb-4">Game Over</div>
              <div className="text-9xl font-black text-white tracking-tighter mb-8">
                {gameState.score}
              </div>
              
              <div className="flex gap-4 mb-12">
                <div className="flex flex-col items-center px-6 py-4 bg-white/5 rounded-3xl border border-white/10">
                  <span className="text-[10px] text-white/40 uppercase font-black mb-1">Best</span>
                  <span className="text-2xl font-black text-white">{gameState.highScore}</span>
                </div>
                <div className="flex flex-col items-center px-6 py-4 bg-white/5 rounded-3xl border border-white/10">
                  <span className="text-[10px] text-white/40 uppercase font-black mb-1">Points</span>
                  <span className="text-2xl font-black text-yellow-400">+{gameState.score}</span>
                </div>
                <div className="flex flex-col items-center px-6 py-4 bg-white/5 rounded-3xl border border-white/10">
                  <span className="text-[10px] text-white/40 uppercase font-black mb-1">Dist</span>
                  <span className="text-2xl font-black text-white">{Math.floor(gameState.distance / 100)}m</span>
                </div>
              </div>

              <div className="flex flex-col gap-4 w-64 items-center">
                <button 
                  onClick={(e) => { e.stopPropagation(); handleTap(); }}
                  className="flex items-center justify-center gap-3 w-full py-5 bg-white text-black font-black uppercase tracking-widest rounded-2xl hover:bg-cyan-400 transition-all active:scale-95 shadow-[0_0_30px_rgba(255,255,255,0.3)]"
                >
                  <RotateCcw className="w-6 h-6" />
                  Try Again
                </button>
                <button 
                  onClick={(e) => { e.stopPropagation(); setView('menu'); }}
                  className="text-white/40 hover:text-white uppercase text-[10px] font-black tracking-widest transition-colors py-2"
                >
                  Main Menu
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}

        {view === 'countdown' && (
          <motion.div 
            key="countdown"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-20 flex items-center justify-center bg-black/20"
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={countdown}
                initial={{ scale: 3, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0, opacity: 0 }}
                transition={{ duration: 0.5, ease: "easeOut" }}
                className="text-[12rem] font-black text-white italic drop-shadow-[0_0_50px_rgba(255,255,255,0.8)]"
              >
                {countdown === 0 ? "GO!" : countdown}
              </motion.div>
            </AnimatePresence>
          </motion.div>
        )}

        {view === 'leaderboard' && (
          <motion.div 
            key="leaderboard"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            className="absolute inset-0 z-30 flex flex-col bg-[#050505]"
          >
            <div className="p-8 flex items-center justify-between border-b border-white/5">
              <h2 className="text-2xl font-black text-white italic tracking-tighter">GLOBAL TOP 5</h2>
              <button 
                onClick={(e) => { e.stopPropagation(); setView('menu'); }}
                className="p-3 bg-white/5 rounded-xl text-white/60"
              >
                BACK
              </button>
            </div>
            
            <div className="flex-1 p-6 flex flex-col gap-3">
              {leaderboard.map((entry: any, i: number) => (
                <div key={i} className={cn(
                  "flex items-center justify-between p-5 rounded-2xl border",
                  (auth.currentUser && entry.userId === auth.currentUser.uid) ? "border-cyan-400 bg-cyan-400/20" : "bg-white/5 border-white/10"
                )}>
                  <div className="flex items-center gap-4">
                    <span className={cn(
                      "text-xl font-black italic",
                      i === 0 ? "text-cyan-400" : "text-white/20"
                    )}>0{i + 1}</span>
                    <span className="text-sm font-bold text-white tracking-widest uppercase truncate max-w-[120px]">{entry.name}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xl font-black text-white">{entry.score}</span>
                    <Trophy className={cn(
                      "w-4 h-4",
                      i === 0 ? "text-yellow-400 fill-yellow-400 shadow-[0_0_10px_yellow]" : "text-white/10"
                    )} />
                  </div>
                </div>
              ))}
              {leaderboard.length === 0 && (
                <div className="flex flex-col items-center justify-center p-12 text-white/20 italic">
                  Loading scores...
                </div>
              )}
            </div>

            <div className="p-8 text-center bg-white/5 mx-6 mb-12 rounded-3xl border border-white/10">
              <p className="text-white/40 text-[10px] font-bold uppercase tracking-widest mb-2">Your High Score</p>
              <p className="text-3xl font-black text-white italic">{gameState.highScore}</p>
            </div>
          </motion.div>
        )}

        {view === 'shop' && (
          <motion.div 
            key="shop"
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            className="absolute inset-0 z-30 flex flex-col bg-[#050505]"
          >
            <div className="p-8 flex items-center justify-between border-b border-white/5">
              <div className="flex flex-col">
                <h2 className="text-2xl font-black text-white italic tracking-tighter">SKIN SHOP</h2>
                <div className="flex items-center gap-2 mt-1">
                  <div className="w-2 h-2 rounded-full bg-yellow-400 animate-pulse outline outline-4 outline-yellow-400/20" />
                  <span className="text-[10px] font-black text-yellow-400 tracking-widest">{totalPoints} NEON POINTS</span>
                </div>
              </div>
              <button 
                onClick={(e) => { e.stopPropagation(); setView('menu'); }}
                className="p-3 bg-white/5 rounded-xl text-white/60 font-black text-[10px] tracking-widest hover:bg-white/10 active:scale-95 transition-all"
              >
                BACK
              </button>
            </div>
            
            <div className="flex-1 p-6 flex flex-col gap-4 overflow-y-auto pb-24">
              {/* Premium Offers First */}
              <div className="grid grid-cols-1 gap-4 mb-2">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!hasAdsRemoved) {
                      setIsProcessingPayment(true);
                      setTimeout(() => {
                        setHasAdsRemoved(true);
                        localStorage.setItem('hasAdsRemoved', 'true');
                        setIsProcessingPayment(false);
                      }, 1500);
                    }
                  }}
                  className={cn(
                    "flex items-center justify-between p-6 rounded-3xl border transition-all",
                    hasAdsRemoved ? "border-white/5 bg-white/5 opacity-50" : "border-yellow-400/30 bg-yellow-400/5 hover:bg-yellow-400/10"
                  )}
                >
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 bg-yellow-400/20 rounded-2xl flex items-center justify-center">
                      <Zap className="w-5 h-5 text-yellow-400" />
                    </div>
                    <div className="flex flex-col items-start">
                      <span className="text-xs font-black text-white tracking-widest">REMOVE ADS</span>
                      <span className="text-[9px] text-white/40 font-bold">Pro experience forever</span>
                    </div>
                  </div>
                  <span className="text-sm font-black text-yellow-400 italic">
                    {hasAdsRemoved ? 'OWNED' : '$2.99'}
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-4">
                {SKINS.map((skin, i) => {
                const isOwned = ownedSkins.includes(skin.name);
                const isEquipped = playerColor === skin.color && playerShape === skin.shape;
                const canAfford = totalPoints >= skin.cost;

                return (
                  <button
                    key={i}
                    onClick={(e) => { 
                      e.stopPropagation();
                      handlePurchase(skin as any);
                    }}
                    className={cn(
                      "relative flex flex-col items-center justify-center p-6 rounded-3xl border transition-all active:scale-95 group",
                      isEquipped ? "border-cyan-400 bg-cyan-400/10" : "border-white/5 bg-white/5",
                      (!isOwned && !canAfford) && "opacity-70 grayscale-[0.3]"
                    )}
                  >
                    <div className="relative mb-6">
                      {/* Shape Preview */}
                      <div 
                        className={cn(
                          "w-12 h-12 transition-transform duration-500 group-hover:rotate-[180deg]",
                          skin.shape === 'square' && "rotate-45",
                          skin.shape === 'star' && "scale-110"
                        )}
                        style={{ 
                          backgroundColor: skin.color, 
                          boxShadow: isEquipped ? `0 0 30px ${skin.color}` : `0 0 10px ${skin.color}`,
                          clipPath: skin.shape === 'circle' ? 'circle(50%)' : 
                                   skin.shape === 'triangle' ? 'polygon(50% 0%, 0% 100%, 100% 100%)' :
                                   skin.shape === 'star' ? 'polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)' :
                                   'none'
                        }}
                      />
                    </div>
                    
                    <span className="text-[10px] font-black tracking-widest text-white uppercase mb-2">{skin.name}</span>
                    
                    {isEquipped ? (
                      <span className="text-[9px] font-black text-cyan-400 tracking-widest">EQUIPPED</span>
                    ) : isOwned ? (
                      <span className="text-[9px] font-black text-white/40 tracking-widest">OWNED</span>
                    ) : (
                      <div className="flex items-center gap-1.5 px-3 py-1 bg-yellow-400/10 rounded-full border border-yellow-400/20">
                        <span className="text-[9px] font-black text-yellow-400">{skin.cost}</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

            {/* Top Up Overlay */}
            <AnimatePresence>
              {isTopUpVisible && (
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-md p-6"
                   onClick={() => !isProcessingPayment && setIsTopUpVisible(false)}
                >
                  <motion.div 
                    initial={{ y: 100 }}
                    animate={{ y: 0 }}
                    exit={{ y: 100 }}
                    onClick={(e) => e.stopPropagation()}
                    className="w-full max-w-sm bg-[#111] border border-white/10 rounded-[40px] p-8 pb-12"
                  >
                    <div className="flex flex-col items-center text-center mb-8">
                      <div className="w-16 h-16 bg-yellow-400/10 rounded-full flex items-center justify-center mb-6">
                        <CreditCard className="w-8 h-8 text-yellow-400" />
                      </div>
                      <h3 className="text-2xl font-black text-white italic tracking-tighter mb-2">INSUFFICIENT POINTS</h3>
                      <p className="text-white/40 text-xs font-medium leading-relaxed">
                        You need more Neon Points to unlock this skin. <br/>
                        Buy points with real money to unlock immediately!
                      </p>
                    </div>

                    <div className="flex flex-col gap-4">
                      {[
                        { id: 'pkg_1', points: 500, price: '0.99', desc: 'Starter Pack' },
                        { id: 'pkg_2', points: 1500, price: '1.99', desc: 'Best Value', popular: true },
                        { id: 'pkg_3', points: 5000, price: '4.99', desc: 'Neon Whale' },
                      ].map((pkg, i) => (
                        <div key={i} className="flex flex-col gap-2">
                          <div className={cn(
                            "flex items-center justify-between p-4 rounded-3xl border",
                            pkg.popular ? "bg-yellow-400/10 border-yellow-400" : "bg-white/5 border-white/10"
                          )}>
                            <div className="flex flex-col">
                              <span className="text-sm font-black text-white tracking-widest">{pkg.points} POINTS</span>
                              <span className="text-[8px] font-black text-white/40 uppercase">{pkg.desc}</span>
                            </div>
                            <span className="text-sm font-black text-yellow-400 italic">${pkg.price}</span>
                          </div>
                          
                          {import.meta.env.VITE_PAYPAL_CLIENT_ID ? (
                            <PayPalButtons 
                              style={{ 
                                layout: 'horizontal',
                                color: 'gold',
                                shape: 'pill',
                                label: 'pay',
                                height: 45
                              }}
                              createOrder={(data, actions) => {
                                return actions.order.create({
                                  intent: "CAPTURE",
                                  purchase_units: [{
                                    amount: {
                                      currency_code: "USD",
                                      value: pkg.price
                                    },
                                    description: `Neon Flip - ${pkg.points} Neon Points`
                                  }]
                                });
                              }}
                              onApprove={async (data, actions) => {
                                if (actions.order) {
                                  await actions.order.capture();
                                  handleTopUp(pkg.points);
                                }
                              }}
                            />
                          ) : (
                            <button
                              disabled={isProcessingPayment}
                              onClick={() => handleTopUp(pkg.points)}
                              className="w-full py-3 bg-white/5 border border-white/10 text-white/40 text-[10px] font-black rounded-2xl hover:bg-white/10"
                            >
                              PAYPAL NOT CONFIGURED (DEMO MODE)
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    {isProcessingPayment && (
                      <div className="mt-8 flex flex-col items-center">
                        <div className="w-6 h-6 border-4 border-yellow-400 border-t-transparent rounded-full animate-spin mb-3" />
                        <span className="text-[10px] font-black text-yellow-400 tracking-widest uppercase">Securing Payment...</span>
                      </div>
                    )}
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Decorative Overlays */}
      <div className="absolute inset-0 pointer-events-none z-40 border-[24px] border-black opacity-20" />
      <div className="absolute top-0 bottom-0 left-0 w-[1px] bg-white/5" />
      <div className="absolute top-0 bottom-0 right-0 w-[1px] bg-white/5" />
      
      {/* Scanline Effect */}
      <div className="absolute inset-0 pointer-events-none z-50 opacity-[0.03] bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.25)_50%),linear-gradient(90deg,rgba(255,0,0,0.06),rgba(0,255,0,0.02),rgba(0,0,255,0.06))] bg-[length:100%_4px,3px_100%]" />

      {/* Auth Error Notification */}
      <AnimatePresence>
        {authError && (
          <motion.div 
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            className="absolute bottom-10 left-10 right-10 z-[100] p-4 bg-red-500/20 backdrop-blur-xl border border-red-500/30 rounded-2xl text-center"
          >
            <p className="text-xs font-black text-red-100 uppercase tracking-widest">{authError}</p>
            <p className="text-[10px] text-red-100/50 mt-1">Please enable Anonymous Authentication in your Firebase project.</p>
            <button 
              onClick={() => setAuthError(null)}
              className="mt-3 text-[10px] font-black text-white/40 hover:text-white"
            >
              DISMISS
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    </PayPalScriptProvider>
  );
}
