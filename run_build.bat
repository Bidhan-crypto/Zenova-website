@echo off
cd "C:\Users\Bidha\OneDrive\Documents\Zenova-complete-updated\Zenova\client"
npm run build > build_output.txt 2>&1
echo BUILD COMPLETE > build_result.txt
type build_output.txt >> build_result.txt
type build_output.txt