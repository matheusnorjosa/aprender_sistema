# Hook: auto-format Python files after Write/Edit.
# Event: PostToolUse(Write|Edit). Reads tool input from stdin (JSON) -- Claude
# Code delivers hook payloads on stdin, NOT via env vars. Runs Black + isort on
# the edited file inside the dev container that mounts THAT checkout's backend.
# No such container (stack down, other worktree) = do nothing: formatting by a
# fixed container name rewrote the same-named file of another checkout.
$inputJson = [Console]::In.ReadToEnd()
$filePath = ""

try {
    $payload = $inputJson | ConvertFrom-Json
    if ($payload.tool_input -and $payload.tool_input.file_path) {
        $filePath = [string]$payload.tool_input.file_path
    }
} catch {
    $filePath = ""
}

# Docker Desktop reports the mount source as C:\..., /c/... or /run/desktop/mnt/host/c/...
function Get-NormalizedPath([string]$path) {
    $p = $path -replace '\\', '/'
    $p = $p -replace '^/run/desktop/mnt/host/([a-zA-Z])/', '$1:/'
    $p = $p -replace '^/([a-zA-Z])/', '$1:/'
    return $p.TrimEnd('/').ToLowerInvariant()
}

# Only format .py files under v2/backend.
if ($filePath -match '^(?<root>.*v2[\\/]backend)[\\/](?<rel>.*\.py)$') {
    $root = Get-NormalizedPath $Matches['root']
    $relativePath = $Matches['rel'] -replace '\\', '/'
    try {
        foreach ($id in @(docker ps -q --filter "label=com.docker.compose.service=web" 2>$null)) {
            $mounts = docker inspect $id --format "{{json .Mounts}}" 2>$null | ConvertFrom-Json
            $app = $mounts | Where-Object { $_.Destination -eq '/app' }
            if ($app -and (Get-NormalizedPath $app.Source) -eq $root) {
                docker exec $id black --quiet "$relativePath" 2>$null
                docker exec $id isort --quiet "$relativePath" 2>$null
                break
            }
        }
    } catch {
        # Docker not running, skip silently
    }
}
