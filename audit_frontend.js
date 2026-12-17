/* Frontend Error Audit for Zenova - simplified version */
const fs = require('fs');
const path = require('path');

const srcDir = 'C:\\Users\\Bidha\\OneDrive\\Documents\\Zenova-complete-updated\\Zenova\\client\\src';

// Find all .js and .jsx files
const allFiles = [];
function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.name.endsWith('.js') || entry.name.endsWith('.jsx')) {
      allFiles.push(full);
    }
  }
}
walk(srcDir);

// Filter out node_modules
const files = allFiles.filter(f => !f.includes('node_modules'));

let totalIssues = 0;
const issues = [];

files.forEach(filePath => {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split('\n');
    
    lines.forEach((line, lineNum) => {
      const trimmed = line.trim();
      
      // Check for setError '' (missing parentheses) - the specific bug we fixed
      if (/^\s*setError\s+['"]\s*$/.test(line)) {
        issues.push(`${filePath}:${lineNum+1}: setError with empty string but no parentheses`);
        totalIssues++;
      }
      if (/^\s*setError\s+$/.test(line)) {
        issues.push(`${filePath}:${lineNum+1}: setError with no arguments`);
        totalIssues++;
      }
    });
    
    // Check lucide-react exports in AdminDashboard
    if (filePath.includes('AdminDashboard')) {
      if (/[^a-z]TV[^a-z]/i.test(line) && line.includes('lucide-react')) {
        issues.push(`${filePath}:${lineNum+1}: TV should be Tv (lucide-react export)`);
        totalIssues++;
      }
      if (/[^a-z]Language[^a-z]/i.test(line) && line.includes('lucide-react')) {
        issues.push(`${filePath}:${lineNum+1}: Language should be Languages (lucide-react export)`);
        totalIssues++;
      }
    }
  } catch (e) {
    issues.push(`${filePath}: Error reading file: ${e.message}`);
    totalIssues++;
  }
});

console.log('========================================');
console.log('FRONTEND AUDIT SUMMARY');
console.log('========================================');
console.log(`Files inspected: ${files.length}`);
console.log(`Total issues found: ${totalIssues}`);
console.log('');

if (totalIssues > 0) {
  console.log('ISSUES:');
  issues.forEach(i => console.log('  - ' + i));
} else {
  console.log('No issues found!');
}

console.log('========================================');