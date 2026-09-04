@echo off
setlocal EnableExtensions

set "MANIFEST=%~1"
set "FULL_IMAGE=%~2"
set "SCRIPT_DIR=%~dp0"
set "INSECURE_CFG=%SCRIPT_DIR%kubeconfig.insecure.json"

echo %FULL_IMAGE% | findstr /i /c:"/movie-editor/movie-editor:" >nul
if not errorlevel 1 (
  echo [ERROR] Refusing to deploy production image: %FULL_IMAGE%
  echo Use movie-editor-v2 image only.
  exit /b 1
)

if not exist "%MANIFEST%" (
  echo [ERROR] manifest not found: %MANIFEST%
  exit /b 1
)

echo [1/3] Apply manifests...
kubectl apply -f "%MANIFEST%" --validate=false
if not errorlevel 1 goto :set_image

echo [WARN] kubectl TLS/auth failed, retry with insecure kubeconfig...
powershell -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT_DIR%_make-insecure-kubeconfig.ps1" -Source "%KUBECONFIG%" -Output "%INSECURE_CFG%"
if errorlevel 1 (
  echo [ERROR] failed to generate insecure kubeconfig.
  goto :auth_failed
)
set "KUBECONFIG=%INSECURE_CFG%"
kubectl apply -f "%MANIFEST%" --validate=false
if errorlevel 1 goto :auth_failed

:set_image
echo.
echo [2/3] Update deployment image...
kubectl set image deployment/movie-editor-v2 movie-editor-v2="%FULL_IMAGE%" -n u3d
if errorlevel 1 goto :auth_failed

echo.
echo [3/3] Wait for rollout...
kubectl rollout status deployment/movie-editor-v2 -n u3d --timeout=300s
if errorlevel 1 (
  echo [ERROR] Rollout failed. Check: kubectl describe pod -l app=movie-editor-v2 -n u3d
  exit /b 1
)

echo.
echo Deploy succeeded: %FULL_IMAGE%
endlocal
exit /b 0

:auth_failed
echo.
echo [ERROR] kubectl cannot authenticate to the cluster.
echo Image is already in Harbor; only the Pod rollout is pending.
endlocal
exit /b 1
