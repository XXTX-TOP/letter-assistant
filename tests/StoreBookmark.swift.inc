#if MAC_APP_STORE && STORE_RUNTIME_TEST
    // Two launches with one isolated identity. The fixture stays in its own
    // container. A real external picker grant needs a separate test on a Mac.
    private func exerciseBookmark(_ phase:String)async throws {
        let base=Self.smokeTarget.deletingLastPathComponent()
        let root=base.appendingPathComponent("BookmarkCheck",isDirectory:true)
        let folder=root.appendingPathComponent(VaultStore.directory,isDirectory:true)
        let file=folder.appendingPathComponent(VaultStore.marker)
        let fs=FileManager.default
        let memo=StoreArchiveBookmark(),vault=VaultStore()
        let secret=String(repeating:"fixture-",count:3)
        let prefs=UserDefaults.standard,preference="StoreArchiveFolder.v1"
        func check(_ condition:Bool,_ label:String) {
            guard condition else {print("STORE_FAIL bookmark",label);fflush(stdout);exit(23)}
        }
        if let _=try await vault.resume(){check(false,"unexpected automatic connection")}
        if phase=="--seed-folder" {
            check(prefs.object(forKey:preference)==nil,"unexpected permission")
            try fs.createDirectory(at:root,withIntermediateDirectories:false)
            let choice=try await memo.picked(root)
            check(!choice.target.existing && choice.expectedID==nil,"first selection")
            let opened=try await vault.connect(choice.target,password:secret,remember:false)
            check(!opened.remembered && prefs.object(forKey:preference)==nil,"opt-in required")
            try await memo.remember(opened)
            let entry=prefs.dictionary(forKey:preference) ?? [:]
            check(Set(entry.keys)==["vault","bookmark"] && entry["vault"] as? String==opened.id &&
                  entry["bookmark"] is Data,"unexpected retained data")
            check(await vault.forget(),"lock")
            check(prefs.synchronize(),"write preferences")
            print("STORE_STAGE bookmark opted in without key")
            return
        }
        check(phase=="--reopen-folder","phase")
        guard let restored=try await memo.resolve() else {throw VaultFailure.unavailable}
        check(restored.target.existing && restored.expectedID != nil &&
              restored.grant.url.resolvingSymlinksInPath()==folder.resolvingSymlinksInPath(),"restored folder")
        do {
            _=try await vault.connect(restored.target,password:secret+"x",remember:false)
            check(false,"wrong password accepted")
        } catch VaultFailure.password {}
        let access=try await vault.connect(restored.target,password:secret,remember:false)
        check(access.id==restored.expectedID && !access.remembered,"reopen identity")
        check(await vault.forget(),"relock")
        await memo.forget()
        check(prefs.object(forKey:preference)==nil,"forget")
        if let _=try await memo.resolve(){check(false,"forgotten folder restored")}
        print("STORE_STAGE bookmark relaunch, password and forget verified")

        // Test invalid grants, replaced identities and missing archives. No
        // branch may create a new archive from a previously saved location.
        prefs.set(["bookmark":Data([0x42,0x43]),"vault":access.id] as [String:Any],forKey:preference)
        do {_=try await memo.resolve();check(false,"invalid bookmark accepted")}catch {}
        check(prefs.object(forKey:preference)==nil,"invalid grant retained")
        try await memo.remember(access)
        let original=try Data(contentsOf:file)
        var replacement=original
        replacement[replacement.endIndex-1] ^= 1
        try replacement.write(to:file,options:.atomic)
        do {_=try await memo.resolve();check(false,"archive changed unnoticed")}catch {}
        check(prefs.object(forKey:preference)==nil,"changed grant retained")
        check(try Data(contentsOf:file)==replacement,"unwanted overwrite")
        try original.write(to:file,options:.atomic)
        try await memo.remember(access)
        try fs.removeItem(at:file)
        do {_=try await memo.resolve();check(false,"missing vault accepted")}catch {}
        check(!fs.fileExists(atPath:file.path) && prefs.object(forKey:preference)==nil,"recreated missing archive")
        let newRoot=base.appendingPathComponent("Reselected",isDirectory:true)
        try fs.createDirectory(at:newRoot,withIntermediateDirectories:false)
        let different=try await memo.picked(newRoot)
        let next=try await vault.connect(different.target,password:secret,remember:false)
        check(next.id != access.id && !next.remembered,"new selection")
        try await memo.remember(next)
        let checked=try await memo.resolve()
        check(checked?.expectedID==next.id,"reselection persisted")
        await memo.forget()
        check(await vault.forget(),"finish")
        print("STORE_STAGE bookmark invalid, changed, missing and reselect verified")
    }
#endif
