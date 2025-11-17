const http = require('http');
const fs = require('fs');
const pathMod = require('path');
const url = require('url');
const crypto = require('crypto');

const database = {
  users: [],
  accounts: [],
  transactions: [],
  budgets: [],
  notifications: [],
  sessions: new Map()
};

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2);
}

function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

function generateSessionId() {
  return crypto.randomBytes(32).toString('hex');
}

function generateUniqueAccountNumber() {
  // 10-digit number, non-zero-leading; ensure uniqueness across accounts
  let acc;
  const exists = (n) => database.accounts.some(a => a.accountNumber === n);
  do {
    acc = Math.floor(1000000000 + Math.random() * 9000000000).toString();
  } while (exists(acc));
  return acc;
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  header.split(';').forEach(pair => {
    const idx = pair.indexOf('=');
    if (idx > -1) {
      const k = pair.slice(0, idx).trim();
      const v = pair.slice(idx + 1).trim();
      if (k) out[k] = v;
    }
  });
  return out;
}
function parseRequestBody(req, callback) {
  let body = '';
  req.on('data', chunk => body += chunk);
  req.on('end', () => {
    try {
      callback(JSON.parse(body));
    } catch (e) {
      callback(null);
    }
  });
}

function initializeDemoData() {
  const demoUser = {
    id: 'demo-user',
    name: 'Demo User',
    email: 'demo@vbanking.com',
    password: hashPassword('demo123'),
    createdAt: new Date().toISOString()
  };
  
  const demoAccount = {
    id: 'demo-account',
    userId: 'demo-user',
    accountNumber: '1234567890',
    accountType: 'checking',
    balance: 5000,
    name: 'Main Checking',
    lowBalanceThreshold: 100
  };
  
  const demoTransactions = [
    {
      id: generateId(),
      userId: 'demo-user',
      accountId: 'demo-account',
      type: 'income',
      category: 'salary',
      amount: 3000,
      description: 'Monthly salary',
      date: new Date().toISOString(),
      balanceAfter: 5000
    },
    {
      id: generateId(),
      userId: 'demo-user',
      accountId: 'demo-account',
      type: 'expense',
      category: 'groceries',
      amount: 150,
      description: 'Grocery shopping',
      date: new Date(Date.now() - 86400000).toISOString(),
      balanceAfter: 2000
    },
    {
      id: generateId(),
      userId: 'demo-user',
      accountId: 'demo-account',
      type: 'expense',
      category: 'utilities',
      amount: 200,
      description: 'Electricity bill',
      date: new Date(Date.now() - 172800000).toISOString(),
      balanceAfter: 2150
    }
  ];
  
  const demoBudgets = [
    {
      id: generateId(),
      userId: 'demo-user',
      category: 'groceries',
      limit: 500,
      spent: 150,
      period: 'monthly',
      createdAt: new Date().toISOString()
    },
    {
      id: generateId(),
      userId: 'demo-user',
      category: 'utilities',
      limit: 300,
      spent: 200,
      period: 'monthly',
      createdAt: new Date().toISOString()
    }
  ];
  
  database.users.push(demoUser);
  database.accounts.push(demoAccount);
  database.transactions.push(...demoTransactions);
  database.budgets.push(...demoBudgets);
}

initializeDemoData();

const routes = {
  
  'POST /api/auth/register': (req, res) => {
    parseRequestBody(req, (data) => {
      if (!data || !data.name || !data.email || !data.password) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Missing required fields' }));
        return;
      }
      
      const existingUser = database.users.find(u => u.email === data.email);
      if (existingUser) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'User already exists' }));
        return;
      }
      
      const userId = generateId();
      const user = {
        id: userId,
        name: data.name,
        email: data.email,
        password: hashPassword(data.password),
        createdAt: new Date().toISOString()
      };
      
      const account = {
        id: generateId(),
        userId: userId,
        accountNumber: generateUniqueAccountNumber(),
        accountType: 'checking',
        balance: Math.floor(Math.random() * 5000) + 1000,
        name: 'Main Checking',
        lowBalanceThreshold: 100
      };
      
      database.users.push(user);
      database.accounts.push(account);
      
      // Create session
      const sessionId = generateSessionId();
      database.sessions.set(sessionId, {
        userId: userId,
        createdAt: new Date().toISOString()
      });
      
      res.writeHead(201, {
        'Content-Type': 'application/json',
        'Set-Cookie': `sessionId=${sessionId}; HttpOnly; Path=/; Max-Age=86400`
      });
      res.end(JSON.stringify({
        user: { id: user.id, name: user.name, email: user.email },
        account: account
      }));
    });
  },
  
  'POST /api/auth/login': (req, res) => {
    parseRequestBody(req, (data) => {
      if (!data || (!data.email && !data.accountNumber) || !data.password) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Missing identifier or password' }));
        return;
      }
      
      let user = null;
      let account = null;
      const hashed = hashPassword(data.password);
      
      if (data.email) {
        user = database.users.find(u => u.email === data.email && u.password === hashed);
        if (!user) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid credentials' }));
          return;
        }
        account = database.accounts.find(a => a.userId === user.id);
      } else if (data.accountNumber) {
        account = database.accounts.find(a => a.accountNumber === data.accountNumber);
        if (!account) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid credentials' }));
          return;
        }
        user = database.users.find(u => u.id === account.userId && u.password === hashed);
        if (!user) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid credentials' }));
          return;
        }
      }
      
      const sessionId = generateSessionId();
      database.sessions.set(sessionId, {
        userId: user.id,
        createdAt: new Date().toISOString()
      });
      
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Set-Cookie': `sessionId=${sessionId}; HttpOnly; Path=/; Max-Age=86400`
      });
      res.end(JSON.stringify({
        user: { id: user.id, name: user.name, email: user.email },
        account: account
      }));
    });
  },

  'POST /api/accounts': (req, res) => {
    const cookies = parseCookies(req);
    const sessionId = cookies.sessionId;
    
    if (!sessionId || !database.sessions.has(sessionId)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not authenticated' }));
      return;
    }
    
    parseRequestBody(req, (data) => {
      if (!data || !data.name || !data.accountType) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Missing required fields' }));
        return;
      }
      const session = database.sessions.get(sessionId);
      const account = {
        id: generateId(),
        userId: session.userId,
        accountNumber: generateUniqueAccountNumber(),
        accountType: data.accountType,
        balance: typeof data.initialBalance === 'number' ? data.initialBalance : 0,
        name: data.name,
        lowBalanceThreshold: 100
      };
      database.accounts.push(account);
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(account));
    });
  },

  'POST /api/accounts/transfer': (req, res) => {
    const cookies = parseCookies(req);
    const sessionId = cookies.sessionId;
    
    if (!sessionId || !database.sessions.has(sessionId)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not authenticated' }));
      return;
    }
    
    parseRequestBody(req, (data) => {
      const { fromAccountId, toAccountId, amount, description } = data || {};
      if (!fromAccountId || !toAccountId || !amount) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Missing required fields' }));
        return;
      }
      const session = database.sessions.get(sessionId);
      if (fromAccountId === toAccountId) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Cannot transfer to the same account' }));
        return;
      }
      const from = database.accounts.find(a => a.id === fromAccountId && a.userId === session.userId);
      const to = database.accounts.find(a => a.id === toAccountId && a.userId === session.userId);
      if (!from || !to) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Account not found' }));
        return;
      }
      const amt = parseFloat(amount);
      if (!(amt > 0)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Amount must be greater than 0' }));
        return;
      }
      if (from.balance < amt) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Insufficient funds' }));
        return;
      }
      
      from.balance -= amt;
      to.balance += amt;
      const now = new Date().toISOString();
      
      const debitTx = {
        id: generateId(),
        userId: session.userId,
        accountId: from.id,
        type: 'expense',
        category: 'transfer',
        amount: amt,
        description: description || `Transfer to ${to.name}`,
        date: now,
        balanceAfter: from.balance
      };
      const creditTx = {
        id: generateId(),
        userId: session.userId,
        accountId: to.id,
        type: 'income',
        category: 'transfer',
        amount: amt,
        description: description || `Transfer from ${from.name}`,
        date: now,
        balanceAfter: to.balance
      };
      database.transactions.push(debitTx, creditTx);
      
      if (from.balance <= (from.lowBalanceThreshold || 100)) {
        database.notifications.push({
          id: generateId(),
          userId: session.userId,
          type: 'low_balance',
          title: 'Low Balance Alert',
          message: `Your account ${from.name} balance is low: $${from.balance.toFixed(2)}`,
          read: false,
          createdAt: now
        });
      }
      
      database.notifications.push({
        id: generateId(),
        userId: session.userId,
        type: 'transaction',
        title: 'Transfer Completed',
        message: `Transfer of $${amt.toFixed(2)} from ${from.name} to ${to.name}`,
        read: false,
        createdAt: now
      });
      
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ debit: debitTx, credit: creditTx }));
    });
  },
  
  'POST /api/auth/logout': (req, res) => {
    const cookies = parseCookies(req);
    const sessionId = cookies.sessionId;
    
    if (sessionId) {
      database.sessions.delete(sessionId);
    }
    
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Set-Cookie': 'sessionId=; HttpOnly; Path=/; Max-Age=0'
    });
    res.end(JSON.stringify({ message: 'Logged out successfully' }));
  },
  
  'GET /api/auth/me': (req, res) => {
    const cookies = parseCookies(req);
    const sessionId = cookies.sessionId;
    
    if (!sessionId || !database.sessions.has(sessionId)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not authenticated' }));
      return;
    }
    
    const session = database.sessions.get(sessionId);
    const user = database.users.find(u => u.id === session.userId);
    const account = database.accounts.find(a => a.userId === user.id);
    
    if (!user) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'User not found' }));
      return;
    }
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      user: { id: user.id, name: user.name, email: user.email },
      account: account
    }));
  },
  
  'GET /api/accounts': (req, res) => {
    const cookies = parseCookies(req);
    const sessionId = cookies.sessionId;
    
    if (!sessionId || !database.sessions.has(sessionId)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not authenticated' }));
      return;
    }
    
    const session = database.sessions.get(sessionId);
    const accounts = database.accounts.filter(a => a.userId === session.userId);
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(accounts));
  },
  
  'GET /api/transactions': (req, res) => {
    const cookies = parseCookies(req);
    const sessionId = cookies.sessionId;
    
    if (!sessionId || !database.sessions.has(sessionId)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not authenticated' }));
      return;
    }
    
    const session = database.sessions.get(sessionId);
    const transactions = database.transactions.filter(t => t.userId === session.userId);
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(transactions));
  },
  
  'POST /api/transactions': (req, res) => {
    const cookies = parseCookies(req);
    const sessionId = cookies.sessionId;
    
    if (!sessionId || !database.sessions.has(sessionId)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not authenticated' }));
      return;
    }
    
    parseRequestBody(req, (data) => {
      if (!data || !data.type || !data.amount || !data.category || !data.accountId) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Missing required fields' }));
        return;
      }
      
      const session = database.sessions.get(sessionId);
      const account = database.accounts.find(a => a.id === data.accountId && a.userId === session.userId);
      
      if (!account) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Account not found' }));
        return;
      }
      
      const amount = parseFloat(data.amount);
      const newBalance = data.type === 'income' ? account.balance + amount : account.balance - amount;
      
      if (newBalance < 0) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Insufficient funds' }));
        return;
      }
      
      account.balance = newBalance;
      
      const transaction = {
        id: generateId(),
        userId: session.userId,
        accountId: data.accountId,
        type: data.type,
        category: data.category,
        amount: amount,
        description: data.description || '',
        date: new Date().toISOString(),
        balanceAfter: newBalance
      };
      
      database.transactions.push(transaction);
      
      if (data.type === 'expense' && newBalance <= (account.lowBalanceThreshold || 100)) {
        const notification = {
          id: generateId(),
          userId: session.userId,
          type: 'low_balance',
          title: 'Low Balance Alert',
          message: `Your account balance is low: $${newBalance.toFixed(2)}`,
          read: false,
          createdAt: new Date().toISOString()
        };
        database.notifications.push(notification);
      }

      if (amount > 1000) {
        const notification = {
          id: generateId(),
          userId: session.userId,
          type: 'large_transaction',
          title: 'Large Transaction Alert',
          message: `A large ${data.type} of $${amount.toFixed(2)} was made to ${data.category}`,
          read: false,
          createdAt: new Date().toISOString()
        };
        database.notifications.push(notification);
      }
      
      if (data.type === 'expense') {
        const budget = database.budgets.find(b => b.userId === session.userId && b.category === data.category);
        if (budget) {
          budget.spent += amount;
          
          if (budget.spent > budget.limit * 0.8) {
            const notification = {
              id: generateId(),
              userId: session.userId,
              type: 'budget_warning',
              title: 'Budget Warning',
              message: `You've spent $${budget.spent.toFixed(2)} of your $${budget.limit} ${data.category} budget`,
              read: false,
              createdAt: new Date().toISOString()
            };
            database.notifications.push(notification);
          }

          if (budget.spent >= budget.limit) {
            const notification = {
              id: generateId(),
              userId: session.userId,
              type: 'budget_threshold',
              title: 'Budget Threshold Reached',
              message: `Your ${data.category} budget of $${budget.limit} has been reached or exceeded`,
              read: false,
              createdAt: new Date().toISOString()
            };
            database.notifications.push(notification);
          }
        }
      }
      
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(transaction));
    });
  },
  
  'GET /api/budgets': (req, res) => {
    const cookies = parseCookies(req);
    const sessionId = cookies.sessionId;
    
    if (!sessionId || !database.sessions.has(sessionId)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not authenticated' }));
      return;
    }
    
    const session = database.sessions.get(sessionId);
    const budgets = database.budgets.filter(b => b.userId === session.userId);
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(budgets));
  },
  
  'POST /api/budgets': (req, res) => {
    const cookies = parseCookies(req);
    const sessionId = cookies.sessionId;
    
    if (!sessionId || !database.sessions.has(sessionId)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not authenticated' }));
      return;
    }
    
    parseRequestBody(req, (data) => {
      if (!data || !data.category || !data.limit) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Missing required fields' }));
        return;
      }
      
      const session = database.sessions.get(sessionId);
      
      const spent = database.transactions
        .filter(t => t.userId === session.userId && t.type === 'expense' && t.category === data.category)
        .reduce((sum, t) => sum + t.amount, 0);
      
      const budget = {
        id: generateId(),
        userId: session.userId,
        category: data.category,
        limit: parseFloat(data.limit),
        spent: spent,
        period: data.period || 'monthly',
        createdAt: new Date().toISOString()
      };
      
      database.budgets.push(budget);
      
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(budget));
    });
  },
  
  'GET /api/notifications': (req, res) => {
    const cookies = parseCookies(req);
    const sessionId = cookies.sessionId;
    
    if (!sessionId || !database.sessions.has(sessionId)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not authenticated' }));
      return;
    }
    
    const session = database.sessions.get(sessionId);
    const notifications = database.notifications.filter(n => n.userId === session.userId);
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(notifications));
  },
  
  'PUT /api/notifications/:id/read': (req, res, id) => {
    const cookies = parseCookies(req);
    const sessionId = cookies.sessionId;
    
    if (!sessionId || !database.sessions.has(sessionId)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not authenticated' }));
      return;
    }
    
    const session = database.sessions.get(sessionId);
    const notification = database.notifications.find(n => n.id === id && n.userId === session.userId);
    
    if (!notification) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Notification not found' }));
      return;
    }
    
    notification.read = true;
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(notification));
  },
  
  'GET /api/statistics': (req, res) => {
    const cookies = parseCookies(req);
    const sessionId = cookies.sessionId;
    
    if (!sessionId || !database.sessions.has(sessionId)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not authenticated' }));
      return;
    }
    
    const session = database.sessions.get(sessionId);
    const userTransactions = database.transactions.filter(t => t.userId === session.userId);
    
    const totalIncome = userTransactions
      .filter(t => t.type === 'income')
      .reduce((sum, t) => sum + t.amount, 0);
    
    const totalExpenses = userTransactions
      .filter(t => t.type === 'expense')
      .reduce((sum, t) => sum + t.amount, 0);
    
    const monthlySpending = {};
    const oneMonthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    
    userTransactions
      .filter(t => t.type === 'expense' && new Date(t.date) >= oneMonthAgo)
      .forEach(t => {
        if (!monthlySpending[t.category]) {
          monthlySpending[t.category] = 0;
        }
        monthlySpending[t.category] += t.amount;
      });
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      totalIncome,
      totalExpenses,
      monthlySpending
    }));
  }
};

const server = http.createServer((req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;
  const method = req.method;
  
  const origin = req.headers.origin || 'http://localhost:3000';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  
  if (method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }
  
  const routeKey = `${method} ${pathname}`;
  
  if (method === 'PUT' && pathname.startsWith('/api/notifications/') && pathname.endsWith('/read')) {
    const id = pathname.split('/')[3];
    routes['PUT /api/notifications/:id/read'](req, res, id);
    return;
  }
  
  if (routes[routeKey]) {
    routes[routeKey](req, res);
    return;
  }
  
  if (pathname === '/' || pathname === '/index.html') {
    fs.readFile(pathMod.join(__dirname, 'public', 'simple.html'), (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end('simple.html not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(data);
    });
    return;
  }
  
  const filePath = pathMod.join(__dirname, 'public', pathname);
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    
    const ext = pathMod.extname(filePath).slice(1);
    const contentType = {
      'html': 'text/html',
      'css': 'text/css',
      'js': 'application/javascript',
      'json': 'application/json'
    }[ext] || 'text/plain';
    
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
});

const PORT = parseInt(process.env.PORT || '3000', 10);
server.listen(PORT, () => {
  console.log(`🚀 V-Banking server is running on http://localhost:${PORT}`);
  console.log(`📊 In-memory database is active`);
  console.log(`🔐 Authentication system is enabled`);
  console.log(`📁 Serving React app with full API integration`);
});