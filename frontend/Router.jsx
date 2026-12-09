import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import Login from './pages/login';
// import Registration from './Pages/registration';
import Dashboard from './pages/dashboard';
import NewDeal from './pages/newDeal';
import Transactions from './pages/transactions';
// import Analyzer from './pages/analyzer.jsx';
// import Sales from './pages/sales.jsx';
import Registration from './pages/registration';
import Settings from './pages/settings';
import Help from './pages/help';
import Assistant from './pages/components/Assistant';
import Admin from './pages/admin';
import AdminLogin from './pages/adminLogin';


function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<Login />} />
        <Route path="/login" element={<Login />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/newDeal" element={<NewDeal />} />
        <Route path="/transactions" element={<Transactions />} />
        {/* <Route path="/analyzer" element={<Analyzer />} /> */}
        <Route path="/register" element={<Registration />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/help" element={<Help />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/admin/login" element={<AdminLogin />} />
      </Routes>
      <div className="tc-dark">
    <Assistant />
      </div>  
    </Router>
  );
}

export default App;