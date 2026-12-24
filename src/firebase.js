import { initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getDatabase } from 'firebase/database'

const firebaseConfig = {
  apiKey: "AIzaSyA4IKpV-v0C_GKBvW_lsZvSL1VH-ATXq1U",
  authDomain: "atletico-champions.firebaseapp.com",
  databaseURL: "https://atletico-champions-default-rtdb.firebaseio.com",
  projectId: "atletico-champions",
  storageBucket: "atletico-champions.firebasestorage.app",
  messagingSenderId: "936642207384",
  appId: "1:936642207384:web:d657dc28ea6cd7f792faed"
}

const app = initializeApp(firebaseConfig)
export const auth = getAuth(app)
export const db = getDatabase(app)
