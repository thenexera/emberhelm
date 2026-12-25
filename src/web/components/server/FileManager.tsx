import { useUpload } from "../../context/UploadContext";
import React, { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { LoadingOverlay } from "../layout/LoadingOverlay";
import axios from "axios";
import { signedAddress } from "../../lib/session";
import {
  ArrowLeft, ArrowUp, Upload, Trash2, Pencil, Save, Archive, Search, X,
  Download, FilePlus, FolderPlus, MoreVertical, FolderDown, RefreshCw
} from "lucide-react";
import { FileIcon } from "../../art/Pictures";
import { useAuth } from "../../context/AuthContext";
import { EmptyState, Field, Loading, Modal, NotLoaded, Spinner, confirmDialog, toast } from "../ui";
import { freeName, inOrder, nameTaken } from "../../lib/fileNames";
import { partOf } from "../../../shared/uploads";

interface FileItem {
  name: string;
  isDirectory: boolean;
  size: number;
}

const ARCHIVE_NAME = /\.(zip|tar|gz|tgz|rar|7z|jar)$/i;
const isArchive = (name: string) => ARCHIVE_NAME.test(name);
const TEXT_NAME = /\.(txt|json|yml|yaml|properties|log|conf|ini|sh|bat|cmd|env|toml|xml|md)$/i;

const formatSize = (bytes: number) => {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  return `${i === 0 ? value : value.toFixed(1)} ${units[i]}`;
};

/** Whose open file on which server it is, while it has changes that are not saved. It is still there after a look at another section. */
const unsaved = new Map<string, { path: string; name: string; text: string; saved: string }>();

export default function FileManager({ serverId }: { serverId: string }) {
  const [files, setFiles] = useState<FileItem[]>([]);
  const { user } = useAuth();
  const place = `${user?.id}/${serverId}`;
  const kept = unsaved.get(place);
  const [path, setPath] = useState(kept?.path ?? "/");
  // The folder `files` belongs to. Until the next folder has arrived, the old rows cannot be pressed.
  const [shownPath, setShownPath] = useState(path);
  const asked = useRef(0);
  const opening = useRef(0); // the file pressed last; opening a folder calls it off
  const [editingFile, setEditingFile] = useState<string | null>(kept?.name ?? null);
  const [fileContent, setFileContent] = useState(kept?.text ?? "");
  const [savedContent, setSavedContent] = useState(kept?.saved ?? "");
  const changed = editingFile !== null && fileContent !== savedContent;
  useEffect(() => {
    if (!changed) {
      unsaved.delete(place);
      return;
    }
    unsaved.set(place, { path, name: editingFile, text: fileContent, saved: savedContent });
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [changed, place, path, editingFile, fileContent, savedContent]);
  const lineNumbers = useMemo(() => Array.from({ length: fileContent.split("\n").length }, (_, i) => i + 1).join("\n"), [fileContent]);
  const gutterRef = useRef<HTMLPreElement>(null);
  const { uploads, startUpload } = useUpload();
  const [searchQuery, setSearchQuery] = useState("");
  const [dropping, setDropping] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());

  // Loading states
  const [isLoading, setIsLoading] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [isUnzipping, setIsUnzipping] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Active Menu row
  const [openMenuRow, setOpenMenuRow] = useState<string | null>(null);

  // Modals
  const [activeModal, setActiveModal] = useState<"create_file" | "create_folder" | "rename" | "delete" | "zip" | null>(null);
  const [modalInput, setModalInput] = useState("");
  const [targetItem, setTargetItem] = useState<{ name: string; isDirectory: boolean } | null>(null);

  const menuRef = useRef<HTMLDivElement>(null);
  const modalInputRef = useRef<HTMLInputElement>(null);
  const resumeInput = useRef<HTMLInputElement>(null);
  const resuming = useRef<ReturnType<typeof partOf>>(null); // the file that box is asked for, and its upload
  // A steady function, so the dialog does not take the cursor out of a field while someone types.
  const closeModal = useCallback(() => setActiveModal(null), []);

  const showToast = (message: string, type: "success" | "error" | "info" = "success") => {
    toast[type](message);
  };

  // Close row menu on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpenMenuRow(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (openMenuRow) menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [openMenuRow]);

  /** Closes a row's menu and hands the keyboard back to the button that opened it. */
  const closeMenu = () => {
    menuRef.current?.querySelector("button")?.focus();
    setOpenMenuRow(null);
  };

  const onMenuKey = (e: React.KeyboardEvent) => {
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[e.key];
    if (e.key === "Escape" || e.key === "Tab") closeMenu();
    if (e.key === "Escape" || to !== undefined) e.preventDefault();
    if (to !== undefined) items.at(to % items.length)?.focus();
  };

  // The row that had the keyboard may be gone after a change. The list takes it then, so it is not lost.
  const listRef = useRef<HTMLDivElement>(null);
  const refreshList = async () => {
    await fetchFiles();
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) listRef.current?.focus();
    });
  };

  // The dialog takes the cursor when it opens; hand it on to the name field.
  useEffect(() => {
    if (activeModal && activeModal !== "delete") modalInputRef.current?.focus();
  }, [activeModal]);

  const fetchFiles = async () => {
    const turn = ++asked.current;
    setIsLoading(true);
    let found: FileItem[] = [];
    let problem: unknown = null;
    try {
      const res = await axios.get(`/api/servers/${serverId}/files?path=${encodeURIComponent(path)}`);
      if (Array.isArray(res.data)) found = inOrder(res.data);
    } catch (e) {
      problem = e;
    }
    if (turn !== asked.current) return; // another folder has been opened since
    setFiles(found);
    setFailure(problem);
    setShownPath(path);
    setIsLoading(false);
  };

  useEffect(() => {
    opening.current++;
    fetchFiles();
    setSelectedFiles(new Set());
    setSearchQuery("");
    setOpenMenuRow(null);
  }, [path, serverId]);

  // What has just been uploaded into this folder shows up by itself.
  const arrived = uploads.filter((upload) => upload.serverId === serverId && upload.path === path && upload.status === "completed").length;
  useEffect(() => {
    if (arrived > 0) fetchFiles();
  }, [arrived]);

  const goUp = () => {
    if (path === "/") return;
    const parts = path.split("/").filter(Boolean);
    parts.pop();
    setPath("/" + parts.join("/"));
  };

  /** Closes the editor, after asking when there is something in it that has not been saved. */
  const leaveEditor = async () => {
    const sure = !changed || await confirmDialog({
      title: "Leave without saving?",
      body: `What you changed in ${editingFile} is lost.`,
      confirmLabel: "Leave without saving",
      cancelLabel: "Keep editing",
      danger: true,
    });
    if (sure) setEditingFile(null);
    return sure;
  };

  const navigateToSegment = async (index: number) => {
    if (editingFile && !(await leaveEditor())) return;
    const parts = path.split("/").filter(Boolean);
    if (index === -1) {
      setPath("/");
      return;
    }
    const newParts = parts.slice(0, index + 1);
    setPath("/" + newParts.join("/"));
  };

  const traverse = (dirName: string) => {
    setPath(path.endsWith("/") ? path + dirName : path + "/" + dirName);
  };

  const openFile = async (name: string) => {
    if (!TEXT_NAME.test(name)) {
      showToast("This kind of file cannot be edited here. Download it to open it on your computer.", "info");
      return;
    }
    const fullPath = path.endsWith("/") ? path + name : path + "/" + name;
    const turn = ++opening.current;
    try {
      setIsLoading(true);
      const res = await axios.get(`/api/servers/${serverId}/files?path=${encodeURIComponent(fullPath)}`);
      if (turn !== opening.current) return; // saving would put this text into the file that is open now
      if (res.data.isFile) {
        const content = String(res.data.content).replace(/\r\n/g, "\n");
        setEditingFile(name);
        setFileContent(content);
        setSavedContent(content);
      }
    } catch (e) {
      if (turn === opening.current) showToast(`${name} could not be opened. Try again.`, "error");
    } finally {
      if (turn === opening.current) setIsLoading(false);
    }
  };

  const saveFile = async () => {
    if (!editingFile || !changed || isSaving) return;
    setIsSaving(true);
    try {
      const fullPath = path.endsWith("/") ? path + editingFile : path + "/" + editingFile;
      // The game writes to these files too, and so may somebody else.
      const { data } = await axios.get(`/api/servers/${serverId}/files?path=${encodeURIComponent(fullPath)}`).catch(() => ({ data: null }));
      if (data?.isFile && String(data.content).replace(/\r\n/g, "\n") !== savedContent && !(await confirmDialog({
        title: `${editingFile} has changed since you opened it`,
        body: "Saving puts your text in the place of the newer file.",
        confirmLabel: "Save my text",
        cancelLabel: "Keep editing",
        danger: true,
      }))) return;
      await axios.post(`/api/servers/${serverId}/files/save`, {
        filePath: fullPath,
        content: fileContent
      });
      setSavedContent(fileContent);
      showToast(`Saved ${editingFile}.`, "success");
    } catch (e) {
      showToast(`${editingFile} could not be saved. Your changes are still in the editor, so try again.`, "error");
    } finally {
      setIsSaving(false);
    }
  };

  // --- Actions ---

  // 1. Download File or Folder
  const handleDownload = (itemName: string, isDirectory: boolean) => {
    const p = path.endsWith("/") ? path : path + "/";
    const fullPath = p + itemName;
    window.open(signedAddress(`/api/servers/${serverId}/files/download?path=${encodeURIComponent(fullPath)}`), "_blank");
    showToast(`Downloading ${isDirectory ? itemName + ".zip" : itemName}.`, "info");
    closeMenu();
  };

  // Bulk Download
  const handleDownloadSelected = () => {
    if (selectedFiles.size === 0) return;
    const p = path.endsWith("/") ? path : path + "/";
    const selectedList = Array.from(selectedFiles);

    if (selectedList.length === 1) {
      const item = files.find(f => f.name === selectedList[0]);
      handleDownload(selectedList[0], item?.isDirectory || false);
      return;
    }

    const queryPaths = selectedList.map(name => encodeURIComponent(p + name)).join("&paths=");
    window.open(signedAddress(`/api/servers/${serverId}/files/download?paths=${queryPaths}`), "_blank");
    showToast(`Downloading ${selectedList.length} items as one zip.`, "info");
  };

  // 2. Create File
  const submitCreateFile = async () => {
    if (!modalInput.trim() || taken) return;
    const fileName = modalInput.trim();
    try {
      const fullPath = path.endsWith("/") ? path + fileName : path + "/" + fileName;
      await axios.post(`/api/servers/${serverId}/files/create`, { filePath: fullPath });
      showToast(`Created ${fileName}.`, "success");
      setActiveModal(null);
      setModalInput("");
      fetchFiles();
      if (TEXT_NAME.test(fileName)) openFile(fileName);
    } catch (e) {
      showToast(`${fileName} could not be created. Check the name, then try again.`, "error");
    }
  };

  // 3. Create Folder
  const submitCreateFolder = async () => {
    if (!modalInput.trim() || taken) return;
    const folderName = modalInput.trim();
    try {
      const fullPath = path.endsWith("/") ? path + folderName : path + "/" + folderName;
      await axios.post(`/api/servers/${serverId}/files/mkdir`, { filePath: fullPath });
      showToast(`Created the folder ${folderName}.`, "success");
      setActiveModal(null);
      setModalInput("");
      fetchFiles();
    } catch (e) {
      showToast(`The folder ${folderName} could not be created. Check the name, then try again.`, "error");
    }
  };

  // 4. Rename File or Folder
  const openRenameModal = (item: { name: string; isDirectory: boolean }) => {
    closeMenu();
    setTargetItem(item);
    setModalInput(item.name);
    setActiveModal("rename");
  };

  const submitRename = async () => {
    if (taken) return;
    if (!targetItem || !modalInput.trim() || modalInput.trim() === targetItem.name) {
      setActiveModal(null);
      return;
    }
    const newName = modalInput.trim();
    const p = path.endsWith("/") ? path : path + "/";
    try {
      await axios.post(`/api/servers/${serverId}/files/rename`, {
        oldPath: p + targetItem.name,
        newPath: p + newName
      });
      showToast(`Renamed to ${newName}.`, "success");
      setActiveModal(null);
      setTargetItem(null);
      setModalInput("");
      refreshList();
    } catch (e) {
      showToast(`${targetItem.name} could not be renamed. Check the new name, then try again.`, "error");
    }
  };

  // 5. Delete File or Folder
  const openDeleteModal = (item?: { name: string; isDirectory: boolean }) => {
    if (item) {
      setTargetItem(item);
    } else {
      setTargetItem(null);
    }
    setActiveModal("delete");
    closeMenu();
  };

  const submitDelete = async () => {
    setIsDeleting(true);
    try {
      const p = path.endsWith("/") ? path : path + "/";
      let pathsToDelete: string[] = [];

      if (targetItem) {
        pathsToDelete = [p + targetItem.name];
      } else {
        pathsToDelete = Array.from(selectedFiles).map(name => p + name);
      }

      await axios.delete(`/api/servers/${serverId}/files`, {
        data: { paths: pathsToDelete }
      });

      showToast(pathsToDelete.length === 1 ? "Deleted 1 item." : `Deleted ${pathsToDelete.length} items.`, "success");
      setSelectedFiles(new Set());
      setActiveModal(null);
      setTargetItem(null);
      refreshList();
    } catch (e) {
      showToast("The delete did not finish. Refresh the folder to see what is left, then try again.", "error");
    } finally {
      setIsDeleting(false);
    }
  };

  // 6. Zip File(s) / Folder(s)
  const zipName = (typed: string) => (typed.trim().endsWith(".zip") ? typed.trim() : `${typed.trim()}.zip`);

  const openZipModal = (item?: { name: string; isDirectory: boolean }) => {
    if (item) {
      setSelectedFiles(new Set([item.name]));
      setModalInput(freeName(`${item.name}.zip`, files));
    } else {
      setModalInput(freeName("archive.zip", files));
    }
    setActiveModal("zip");
    closeMenu();
  };

  const submitZip = async () => {
    if (selectedFiles.size === 0 || !modalInput.trim() || taken) return;
    const outputName = zipName(modalInput);

    setIsZipping(true);
    try {
      const p = path.endsWith("/") ? path : path + "/";
      await axios.post(`/api/servers/${serverId}/files/zip`, {
        dirPath: p,
        fileNames: Array.from(selectedFiles),
        outputName
      });
      showToast(`Compressed into ${outputName}.`, "success");
      setSelectedFiles(new Set());
      setActiveModal(null);
      fetchFiles();
    } catch (e) {
      showToast(`${outputName} could not be made. Try again.`, "error");
    } finally {
      setIsZipping(false);
    }
  };

  // 7. Unzip File
  const handleUnzipItem = async (itemName: string) => {
    setIsUnzipping(true);
    closeMenu();
    try {
      const p = path.endsWith("/") ? path : path + "/";
      await axios.post(`/api/servers/${serverId}/files/unzip`, {
        path: p + itemName
      });
      showToast(`Extracted ${itemName}.`, "success");
      setSelectedFiles(new Set());
      fetchFiles();
    } catch (e: any) {
      const errorMsg = e.response?.data?.error || e.message || `${itemName} could not be extracted.`;
      showToast(errorMsg, "error");
    } finally {
      setIsUnzipping(false);
    }
  };

  // File Upload
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    Array.from(e.target.files ?? []).forEach((file) => startUpload(file, serverId, path));
    e.target.value = "";
  };

  // Selection helpers
  const toggleSelectAll = () => {
    if (selectedFiles.size === filteredFiles.length) {
      setSelectedFiles(new Set());
    } else {
      setSelectedFiles(new Set(filteredFiles.map(f => f.name)));
    }
  };

  // An upload that broke off leaves a .part file behind. To finish it, the same file has to be chosen again.
  const finishUpload = (part: string) => {
    closeMenu();
    resuming.current = partOf(part);
    resumeInput.current?.click();
  };

  const handleResume = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file && file.name === resuming.current?.file) startUpload(file, serverId, path, resuming.current.id);
    else if (file) showToast(`Choose the same file as before: ${resuming.current?.file}.`, "error");
  };

  const toggleSelectFile = (name: string) => {
    const newSet = new Set(selectedFiles);
    if (newSet.has(name)) {
      newSet.delete(name);
    } else {
      newSet.add(name);
    }
    setSelectedFiles(newSet);
  };

  const filteredFiles = files.filter(f => f.name.toLowerCase().includes(searchQuery.toLowerCase()));

  // Path segments for breadcrumbs
  const pathSegments = path.split("/").filter(Boolean);

  const selectedNames = Array.from(selectedFiles) as string[];
  const onlySelected = selectedNames.length === 1 ? selectedNames[0] : null;

  // Making something under a name that is in use would empty a file or do nothing at all, so it is refused.
  const taken =
    activeModal === "zip" ? nameTaken(zipName(modalInput), files)
    : activeModal === "rename" ? nameTaken(modalInput, files, targetItem?.name)
    : activeModal === "create_file" || activeModal === "create_folder" ? nameTaken(modalInput, files)
    : "";

  // On a phone a long path does not fit: show its end, which is where you are.
  const crumbsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (crumbsRef.current) crumbsRef.current.scrollLeft = crumbsRef.current.scrollWidth;
  }, [path, editingFile]);

  const crumb = "flex h-7 shrink-0 items-center gap-1.5 px-1.5 hover:bg-white/8 hover:text-ink max-sm:h-9";
  const breadcrumb = (
    <nav ref={crumbsRef} aria-label="Folder path" className="well no-scrollbar flex min-w-0 flex-1 basis-[180px] items-center overflow-x-auto px-1 font-mono text-[12.5px]">
      <button type="button" onClick={() => navigateToSegment(-1)} className={`${crumb} font-sans ${path === "/" && !editingFile ? "text-ink" : "text-ink-muted"}`} title="Top folder">
        <FileIcon name="" isFolder size={20} /> Server folder
      </button>
      {pathSegments.map((seg, i) => (
        <React.Fragment key={i}>
          <span className="shrink-0 text-ink-faint" aria-hidden="true">/</span>
          <button
            type="button"
            onClick={() => navigateToSegment(i)}
            className={`${crumb} ${i === pathSegments.length - 1 && !editingFile ? "text-ink" : "text-ink-muted"}`}
          >
            <span className="max-w-[220px] truncate" title={seg}>{seg}</span>
          </button>
        </React.Fragment>
      ))}
      {editingFile && (
        <>
          <span className="shrink-0 text-ink-faint" aria-hidden="true">/</span>
          <span className="shrink-0 px-1.5 text-ink" aria-current="page">{editingFile}</span>
        </>
      )}
    </nav>
  );

  if (editingFile) {
    const code = "p-3.5 font-mono text-[16px] leading-[1.6] sm:text-[13px]";
    return (
      <div className="flex min-h-0 flex-1 flex-col p-4 sm:p-6 lg:px-8">
        <section className="panel flex min-h-[320px] flex-1 flex-col" aria-label={`Editing ${editingFile}`}>
          <div className="panel-header shrink-0 flex-wrap !justify-start !px-3">
            <button type="button" onClick={leaveEditor} className="btn btn-ghost btn-icon" aria-label="Back to the folder" title="Back to the folder">
              <ArrowLeft />
            </button>
            {breadcrumb}
            <div className="flex items-center gap-3 max-sm:w-full max-sm:justify-between">
              <span className={`tag ${changed ? "tag-warn" : ""}`} role="status">{changed ? "Not saved yet" : "Saved"}</span>
              <button type="button" className="btn btn-primary" disabled={isSaving || !changed} onClick={saveFile} title="Ctrl+S saves too">
                {isSaving ? <Spinner /> : <Save />} Save changes
              </button>
            </div>
          </div>
          <div className="terminal flex min-h-0 flex-1 focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-accent/60">
            <pre ref={gutterRef} aria-hidden="true" className={`${code} shrink-0 select-none overflow-hidden border-r border-white/6 !pr-3 text-right text-ink-faint/70`}>{lineNumbers}</pre>
            <textarea
              value={fileContent}
              onChange={(e) => setFileContent(e.target.value)}
              onScroll={(e) => { if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop; }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                  e.preventDefault();
                  void saveFile();
                }
              }}
              wrap="off"
              className={`${code} min-w-0 flex-1 resize-none !border-0 !bg-transparent !shadow-none`}
              spellCheck={false}
              autoCapitalize="off"
              aria-label={`Contents of ${editingFile}`}
            />
          </div>
        </section>
      </div>
    );
  }

  const modalTitle =
    activeModal === "create_file" ? "New file"
    : activeModal === "create_folder" ? "New folder"
    : activeModal === "rename" ? `Rename ${targetItem?.isDirectory ? "folder" : "file"}`
    : activeModal === "zip" ? "Compress into a zip"
    : activeModal === "delete"
      ? targetItem
        ? `Delete this ${targetItem.isDirectory ? "folder" : "file"}?`
        : `Delete ${selectedFiles.size} ${selectedFiles.size === 1 ? "item" : "items"}?`
      : "";

  return (
    <div className="page">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="section-title">Files</h2>
          <p className="mt-1 text-[13px] text-ink-muted">Everything in this server's folder. Open a text file to edit it here.</p>
        </div>
        <div className="flex gap-2 max-sm:w-full max-sm:[&>.btn]:flex-1 max-sm:[&>.btn]:px-2">
          <button type="button" className="btn btn-secondary" onClick={() => { setModalInput(""); setActiveModal("create_file"); }}>
            <FilePlus /> New file
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => { setModalInput(""); setActiveModal("create_folder"); }}>
            <FolderPlus /> New folder
          </button>
          <label className="btn btn-primary relative cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent">
            <input type="file" multiple onChange={handleFileUpload} className="sr-only" />
            <Upload /> Upload
          </label>
          <input ref={resumeInput} type="file" hidden onChange={handleResume} />
        </div>
      </div>

      <div
        ref={listRef}
        tabIndex={-1}
        className="panel outline-none"
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDropping(true);
        }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false); }}
        onDrop={(e) => {
          e.preventDefault();
          setDropping(false);
          Array.from(e.dataTransfer.files).forEach((file) => startUpload(file, serverId, path));
        }}
      >
        <div className="panel-header flex-wrap !justify-start !px-3">
          <button
            type="button"
            onClick={goUp}
            disabled={path === "/"}
            className="btn btn-ghost btn-icon"
            aria-label="Up one folder"
            title="Up one folder"
          >
            <ArrowUp />
          </button>
          {breadcrumb}
          <div className="flex w-full items-center gap-1 sm:w-auto">
            <div className="field-icon min-w-0 flex-1 sm:w-60 sm:flex-none">
              <Search />
              <input
                type="text"
                placeholder="Find in this folder"
                aria-label="Find in this folder"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="pr-9"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-ink-faint hover:text-ink"
                  aria-label="Clear the search"
                  title="Clear the search"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <button type="button" onClick={fetchFiles} className="btn btn-ghost btn-icon" aria-label="Refresh" title="Refresh">
              {isLoading ? <Spinner /> : <RefreshCw />}
            </button>
          </div>
        </div>

        {isLoading && files.length === 0 ? (
          <Loading label="Loading files" />
        ) : failure ? (
          <NotLoaded title="This folder could not be loaded" error={failure} onRetry={fetchFiles} />
        ) : filteredFiles.length === 0 ? (
          files.length === 0 ? (
            <EmptyState art="crate" title="This folder is empty" text="Upload a file, or create a new file or folder here." />
          ) : (
            <EmptyState
              art="signpost"
              title="Nothing here matches"
              text="No file or folder in this folder has that in its name."
              action={<button type="button" className="btn btn-secondary" onClick={() => setSearchQuery("")}>Clear the search</button>}
            />
          )
        ) : (
          <table className={`table ${shownPath === path ? "" : "pointer-events-none opacity-60"}`}>
            <thead>
              <tr>
                <th className="!p-0">
                  <label className="flex h-9 w-12 cursor-pointer items-center justify-center">
                    <input
                      type="checkbox"
                      checked={selectedFiles.size === filteredFiles.length}
                      onChange={toggleSelectAll}
                      aria-label="Select everything shown"
                    />
                  </label>
                </th>
                <th className="!pl-1">Name</th>
                <th className="hidden text-right sm:table-cell">Size</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {filteredFiles.map((f, index) => {
                const isSelected = selectedFiles.has(f.name);
                const isMenuOpen = openMenuRow === f.name;
                // Near the end of a long list the menu opens upwards, so it stays inside the list.
                const menuOpensUp = index >= 4 && index >= filteredFiles.length - 3;

                return (
                  <tr key={f.name} className={isSelected ? "[&>td]:bg-accent/10" : ""}>
                    <td className="!p-0">
                      <label className="flex h-12 w-12 cursor-pointer items-center justify-center">
                        <input type="checkbox" checked={isSelected} onChange={() => toggleSelectFile(f.name)} aria-label={`Select ${f.name}`} />
                      </label>
                    </td>

                    <td className="w-full max-w-0 !py-0 !pl-1">
                      <button
                        type="button"
                        onClick={() => (f.isDirectory ? traverse(f.name) : openFile(f.name))}
                        className="group flex h-12 w-full min-w-0 items-center gap-3 text-left focus-visible:-outline-offset-2"
                        title={f.isDirectory ? `Open the folder ${f.name}` : `Open ${f.name}`}
                      >
                        <FileIcon name={f.name} isFolder={f.isDirectory} size={32} />
                        <span className="min-w-0 truncate font-mono text-[13px] text-ink group-hover:underline group-hover:underline-offset-4">{f.name}</span>
                      </button>
                    </td>

                    <td className="num hidden whitespace-nowrap text-right sm:table-cell">
                      {f.isDirectory ? <span className="text-ink-faint">Folder</span> : formatSize(f.size)}
                    </td>

                    <td className="whitespace-nowrap pl-0">
                      <div className="flex items-center justify-end gap-0.5">
                        {isArchive(f.name) && (
                          <button
                            type="button"
                            onClick={() => handleUnzipItem(f.name)}
                            className="btn btn-ghost btn-icon btn-sm hidden sm:inline-flex"
                            aria-label={`Extract ${f.name} into this folder`}
                            title="Extract into this folder"
                          >
                            <FolderDown />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDownload(f.name, f.isDirectory)}
                          className="btn btn-ghost btn-icon btn-sm hidden sm:inline-flex"
                          aria-label={`Download ${f.name}`}
                          title={f.isDirectory ? "Download as a zip" : "Download"}
                        >
                          <Download />
                        </button>

                        <div className="relative" ref={isMenuOpen ? menuRef : null}>
                          <button
                            type="button"
                            onClick={() => setOpenMenuRow(isMenuOpen ? null : f.name)}
                            className="btn btn-ghost btn-icon btn-sm"
                            aria-label={`More actions for ${f.name}`}
                            aria-haspopup="menu"
                            aria-expanded={isMenuOpen}
                            title="More actions"
                          >
                            <MoreVertical />
                          </button>

                          {isMenuOpen && (
                            <div
                              role="menu"
                              aria-label={`Actions for ${f.name}`}
                              className={`menu absolute right-0 z-30 w-52 whitespace-normal ${menuOpensUp ? "bottom-full mb-1" : "top-full mt-1"}`}
                              onKeyDown={onMenuKey}
                            >
                              <button type="button" role="menuitem" className="menu-item" onClick={() => handleDownload(f.name, f.isDirectory)}>
                                <Download /> {f.isDirectory ? "Download as a zip" : "Download"}
                              </button>

                              <button type="button" role="menuitem" className="menu-item" onClick={() => openRenameModal(f)}>
                                <Pencil /> Rename
                              </button>

                              <button type="button" role="menuitem" className="menu-item" onClick={() => openZipModal(f)}>
                                <Archive /> Compress into a zip
                              </button>

                              {isArchive(f.name) && (
                                <button type="button" role="menuitem" className="menu-item" onClick={() => handleUnzipItem(f.name)}>
                                  <FolderDown /> Extract into this folder
                                </button>
                              )}

                              {partOf(f.name) && (
                                <button type="button" role="menuitem" className="menu-item" onClick={() => finishUpload(f.name)}>
                                  <Upload /> Finish this upload
                                </button>
                              )}

                              <div className="divider my-1" role="separator" />

                              <button type="button" role="menuitem" className="menu-item menu-item-danger" onClick={() => openDeleteModal(f)}>
                                <Trash2 /> Delete
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {selectedFiles.size > 0 && (
          <div className="float sticky bottom-0 z-20 flex flex-wrap items-center gap-1 px-3 py-1.5">
            <span className="num mr-2 px-1 text-[13px] font-medium text-ink">{selectedFiles.size} selected</span>

            <button type="button" onClick={handleDownloadSelected} className="btn btn-ghost btn-sm" title={selectedFiles.size > 1 ? "Download as one zip" : "Download"}>
              <Download /> Download
            </button>

            {onlySelected && (
              <button
                type="button"
                onClick={() => {
                  const name = Array.from(selectedFiles)[0];
                  const item = files.find(f => f.name === name);
                  if (item) openRenameModal(item);
                }}
                className="btn btn-ghost btn-sm"
              >
                <Pencil /> Rename
              </button>
            )}

            {onlySelected && isArchive(onlySelected) && (
              <button type="button" onClick={() => handleUnzipItem(onlySelected)} disabled={isUnzipping} className="btn btn-ghost btn-sm" title="Extract into this folder">
                {isUnzipping ? <Spinner /> : <FolderDown />} Extract
              </button>
            )}

            <button type="button" onClick={() => openZipModal()} disabled={isZipping} className="btn btn-ghost btn-sm" title="Compress into a zip">
              {isZipping ? <Spinner /> : <Archive />} Compress
            </button>

            <button type="button" onClick={() => openDeleteModal()} disabled={isDeleting} className="btn btn-ghost btn-sm hover:!text-bad">
              {isDeleting ? <Spinner /> : <Trash2 />} Delete
            </button>

            <button
              type="button"
              onClick={() => setSelectedFiles(new Set())}
              className="btn btn-ghost btn-icon btn-sm ml-auto"
              aria-label="Clear the selection"
              title="Clear the selection"
            >
              <X />
            </button>
          </div>
        )}

        {dropping && (
          <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-sunken/85 outline-2 -outline-offset-8 outline-accent">
            <p className="float flex items-center gap-2.5 px-4 py-3 text-[13.5px] text-ink">
              <Upload size={16} className="text-accent" /> Let go to upload into {pathSegments.length > 0 ? pathSegments[pathSegments.length - 1] : "the server folder"}
            </p>
          </div>
        )}
      </div>

      <Modal
        open={activeModal !== null}
        onClose={closeModal}
        title={modalTitle}
        dismissable={!isDeleting && !isZipping}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={closeModal} disabled={isDeleting || isZipping}>
              Cancel
            </button>
            {activeModal === "create_file" && (
              <button type="button" className="btn btn-primary" onClick={submitCreateFile} disabled={!modalInput.trim() || Boolean(taken)}>Create file</button>
            )}
            {activeModal === "create_folder" && (
              <button type="button" className="btn btn-primary" onClick={submitCreateFolder} disabled={!modalInput.trim() || Boolean(taken)}>Create folder</button>
            )}
            {activeModal === "rename" && (
              <button type="button" className="btn btn-primary" onClick={submitRename} disabled={!modalInput.trim() || Boolean(taken)}>Rename</button>
            )}
            {activeModal === "zip" && (
              <button type="button" className="btn btn-primary" onClick={submitZip} disabled={isZipping || !modalInput.trim() || Boolean(taken)}>
                {isZipping && <Spinner />} Compress
              </button>
            )}
            {activeModal === "delete" && (
              <button type="button" className="btn btn-danger" onClick={submitDelete} disabled={isDeleting}>
                {isDeleting && <Spinner />}
                {targetItem ? `Delete ${targetItem.isDirectory ? "folder" : "file"}` : `Delete ${selectedFiles.size} ${selectedFiles.size === 1 ? "item" : "items"}`}
              </button>
            )}
          </>
        }
      >
        {activeModal === "create_file" && (
          <>
            <Field label="File name" hint="Include the ending, such as .yml or .txt." error={taken} htmlFor="file-manager-name">
              <input
                id="file-manager-name"
                ref={modalInputRef}
                type="text"
                className="font-mono"
                placeholder="config.yml"
                value={modalInput}
                onChange={(e) => setModalInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submitCreateFile()}
              />
            </Field>
            <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Common file names">
              {["config.yml", "server.properties", "settings.json", "eula.txt"].filter((name) => !nameTaken(name, files)).map((name) => (
                <button key={name} type="button" onClick={() => setModalInput(name)} className="btn btn-secondary btn-sm font-mono">
                  {name}
                </button>
              ))}
            </div>
          </>
        )}

        {activeModal === "create_folder" && (
          <Field label="Folder name" error={taken} htmlFor="file-manager-name">
            <input
              id="file-manager-name"
              ref={modalInputRef}
              type="text"
              className="font-mono"
              placeholder="plugins"
              value={modalInput}
              onChange={(e) => setModalInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submitCreateFolder()}
            />
          </Field>
        )}

        {activeModal === "rename" && (
          <Field label="New name" error={taken} htmlFor="file-manager-name">
            <input
              id="file-manager-name"
              ref={modalInputRef}
              type="text"
              className="font-mono"
              value={modalInput}
              onChange={(e) => setModalInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submitRename()}
            />
          </Field>
        )}

        {activeModal === "zip" && (
          <Field
            label="Name of the zip"
            hint={`${selectedFiles.size === 1 ? "The selected item is" : `The ${selectedFiles.size} selected items are`} packed into this file, which is saved in the folder you are in.`}
            error={taken}
            htmlFor="file-manager-name"
          >
            <input
              id="file-manager-name"
              ref={modalInputRef}
              type="text"
              className="font-mono"
              placeholder="archive.zip"
              value={modalInput}
              onChange={(e) => setModalInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submitZip()}
            />
          </Field>
        )}

        {activeModal === "delete" && (
          <p className="text-[13.5px] leading-relaxed text-ink-muted">
            {targetItem ? (
              <>
                <code className="mono break-all text-ink">{targetItem.name}</code>{" "}
                {targetItem.isDirectory ? "and everything inside it are deleted for good." : "is deleted for good."}
              </>
            ) : (
              <>
                {selectedFiles.size === 1 ? "The selected item is" : `The ${selectedFiles.size} selected items are`} deleted for good, along with everything inside any folder among them.
              </>
            )}{" "}
            This cannot be undone.
          </p>
        )}
      </Modal>

      {isUnzipping && <LoadingOverlay message="Extracting the archive" />}
    </div>
  );
}
